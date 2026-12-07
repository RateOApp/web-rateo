"use client";

import { useState } from "react";
import Link from "next/link";
import { Bookmark, BookmarkCheck, Check, Loader2, Send } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  useKycGate,
  useParticipationLock,
} from "@/components/dashboard/dashboard-providers";
import { JobMenu } from "@/components/jobs/job-menu";
import { RemoveDialog } from "@/components/saved/remove-dialog";
import { OpenInAppButton } from "@/components/shared/open-in-app-button";
import { ShareButton } from "@/components/shared/share-button";
import { Button } from "@/components/ui/button";
import { APPLIED_JOBS_KEY, useAppliedJobs } from "@/hooks/use-applied-jobs";
import { JOB_FEED_KEY } from "@/hooks/use-jobs";
import { MY_INTERESTS_KEY, useMyInterests } from "@/hooks/use-my-interests";
import { SAVED_JOBS_KEY, useSavedJobs } from "@/hooks/use-saved-jobs";
import { getApiErrorMessage } from "@/lib/api/client";
import { isDeadlinePast } from "@/lib/format";
import { jobPath } from "@/lib/job-path";
import { addPendingJob } from "@/lib/job-intent";
import type { Role } from "@/lib/session";
import { trackMeta } from "@/lib/meta-pixel";
import { jobsService } from "@/services/jobs";
import { isImportedJob, type AnyJob, type JobApplication } from "@/types/api";
import { isApplicationWithdrawable } from "@/types/dashboard";

type Viewer = { authenticated: boolean; role: Role | null };

type JobActionsProps = {
  job: AnyJob;
  viewer: Viewer;
  /** Best-effort seeds; the cached queries and the API settle the real state. */
  initialApplied?: boolean;
  initialSaved?: boolean;
};

function statusOf(error: unknown): number | undefined {
  if (typeof error === "object" && error !== null && "response" in error) {
    const response = (error as { response?: { status?: number } }).response;
    if (typeof response?.status === "number") return response.status;
  }
  return undefined;
}

/**
 * The only interactive part of the job detail page. Everything around it stays
 * server-rendered.
 *
 * NOTE: this component also renders on the PUBLIC job page, where the
 * dashboard providers are not mounted. `useKycGate` / `useParticipationLock`
 * degrade to self-contained dialogs there (see `dashboard-providers.tsx`), so
 * both `kyc.fallback` and `lock.fallback` must be rendered.
 */
export function JobActions({
  job,
  viewer,
  initialApplied = false,
  initialSaved = false,
}: JobActionsProps) {
  const queryClient = useQueryClient();
  const kyc = useKycGate();
  const lock = useParticipationLock();

  const isIndividual = viewer.authenticated && viewer.role !== "company";
  const savedJobs = useSavedJobs(isIndividual);
  const appliedJobs = useAppliedJobs(isIndividual);
  const myInterests = useMyInterests(isIndividual);

  // `null` = trust the server/cache; true/false = a local apply/withdraw.
  const [appliedOverride, setAppliedOverride] = useState<boolean | null>(null);
  const [savedLocal, setSavedLocal] = useState(false);
  // `null` = "no local decision yet, trust the server"; the public page never
  // gets `hasRegisteredInterest`, so the my-interests list answers there.
  const [interestOverride, setInterestOverride] = useState<boolean | null>(null);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawApplicationOpen, setWithdrawApplicationOpen] = useState(false);
  const [pending, setPending] = useState<"apply" | "save" | "interest" | "withdraw" | null>(null);

  const imported = isImportedJob(job);
  const expired = isDeadlinePast(job.deadline);
  const closed = !imported && job.status === "closed";
  const shut = closed || expired;
  const shutReason = closed ? "This role has been closed" : "The deadline has passed";

  const appliedEntry = appliedJobs.data?.find((entry) => entry.job?._id === job._id);
  const applied = appliedOverride ?? (initialApplied || Boolean(appliedEntry));
  // Withdrawable only before a decision. A fresh local apply is 'pending' until
  // the applied-jobs cache catches up.
  const canWithdrawApplication =
    applied &&
    (appliedEntry ? isApplicationWithdrawable(appliedEntry.status) : appliedOverride === true);
  // An open offer must be answered from the Applications tab (withdrawing is
  // not allowed while an offer is pending).
  const hasOffer = applied && String(appliedEntry?.status).toLowerCase() === "offered";
  const saved =
    initialSaved || savedLocal || Boolean(savedJobs.data?.some((entry) => entry._id === job._id));
  const interested =
    interestOverride ??
    Boolean(
      (imported && job.hasRegisteredInterest) ||
        myInterests.data?.some((entry) => entry.job?._id === job._id),
    );

  // Share/return links use the readable slug URL; every API call below stays on
  // `job._id`, which is the only form the write endpoints accept.
  const jobHref = jobPath(job);
  const shareTitle = job.title?.trim() || "Job on Rate'O";

  // Share/copy plus the Android-only "Open in app" affordance - the same row in
  // all three viewer states below, so it is built once.
  const shareRow = (
    <>
      <ShareButton
        path={jobHref}
        title={shareTitle}
        direction="column"
        className="h-11 w-full"
      />
      <OpenInAppButton path={jobHref} className="h-11 w-full" />
    </>
  );

  async function run<T>(
    kind: "apply" | "save" | "interest" | "withdraw",
    action: () => Promise<T>,
    onSuccess: (result: T) => void,
  ) {
    if (pending) return;
    setPending(kind);
    try {
      const result = await action();
      onSuccess(result);
    } catch (error) {
      const status = statusOf(error);
      const message = getApiErrorMessage(error, "Something went wrong");

      if (status === 403 && /kyc|verif/i.test(message)) {
        // The backend gates apply/save behind approved KYC.
        kyc.open();
        // Keep the intent server-side so it is applied once KYC is approved.
        void jobsService
          .storeIntents([{ jobId: job._id, jobType: isImportedJob(job) ? "imported" : "job" }])
          .catch(() => {});
      } else if (status === 400 && /already/i.test(message)) {
        // "You have already applied for this job" / "already saved".
        if (kind === "apply") setAppliedOverride(true);
        if (kind === "save") setSavedLocal(true);
        toast.info(message);
      } else if (status !== 403 || !/participation/i.test(message)) {
        // A PARTICIPATION_OVERDUE 403 already opened the lock dialog through
        // the axios interceptor - no toast on top of it.
        toast.error(message);
      }
    } finally {
      setPending(null);
    }
  }

  /* ---- signed out ------------------------------------------------------ */

  if (!viewer.authenticated) {
    // Remembered before navigating so registration/KYC can finish the job later.
    const rememberJob = () =>
      addPendingJob({
        jobId: job._id,
        jobType: isImportedJob(job) ? "imported" : "job",
        href: jobHref,
        title: job.title,
      });
    return (
      <div className="flex flex-col gap-2">
        <Button asChild size="lg" className="h-11 w-full bg-brand-700 text-white">
          <Link href={`/login?next=${encodeURIComponent(jobHref)}`} onClick={rememberJob}>
            Log in to apply
          </Link>
        </Button>
        <Button asChild variant="outline" size="lg" className="h-11 w-full">
          <Link href={`/register?next=${encodeURIComponent(jobHref)}`} onClick={rememberJob}>
            Create account
          </Link>
        </Button>
        {shareRow}
      </div>
    );
  }

  /* ---- company viewer -------------------------------------------------- */

  if (viewer.role === "company") {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          You&rsquo;re signed in as a company, so you can&rsquo;t apply for roles.
        </p>
        {shareRow}
      </div>
    );
  }

  /* ---- individual ------------------------------------------------------ */

  function handleApply() {
    // Pre-empt the two server-side gates so the user gets the right dialog
    // instead of a bare 403.
    if (lock.isOverdue) {
      lock.open();
      return;
    }
    if (!kyc.requireVerified()) return;

    void run(
      "apply",
      () => jobsService.apply(job._id),
      () => {
        trackMeta("SubmitApplication");
        setAppliedOverride(true);
        void queryClient.invalidateQueries({ queryKey: APPLIED_JOBS_KEY });
        toast.success("Application submitted");
      },
    );
  }

  function handleSave() {
    if (!kyc.requireVerified()) return;

    void run(
      "save",
      () => jobsService.save(job._id),
      () => {
        setSavedLocal(true);
        void queryClient.invalidateQueries({ queryKey: SAVED_JOBS_KEY });
        toast.success("Job saved");
      },
    );
  }

  function refreshInterest() {
    void queryClient.invalidateQueries({ queryKey: MY_INTERESTS_KEY });
    void queryClient.invalidateQueries({ queryKey: JOB_FEED_KEY });
  }

  function handleInterest() {
    if (lock.isOverdue) {
      lock.open();
      return;
    }
    if (!kyc.requireVerified()) return;

    void run(
      "interest",
      () => jobsService.expressInterest(job._id),
      (result) => {
        setInterestOverride(true);
        refreshInterest();
        if (!result.alreadyRegistered) trackMeta("SubmitApplication");
        if (result.alreadyRegistered) {
          toast.info("Already applied", {
            description: "You've already applied to this job",
          });
        } else {
          toast.success("Application sent", {
            description: "The company will be notified of your application",
          });
        }
      },
    );
  }

  /** Like interest, withdrawing an application is never KYC/participation-gated. */
  function handleWithdrawApplication() {
    setWithdrawApplicationOpen(false);

    void run(
      "withdraw",
      () => jobsService.withdrawApplication(job._id),
      () => {
        setAppliedOverride(false);
        queryClient.setQueryData<JobApplication[]>(APPLIED_JOBS_KEY, (old) =>
          Array.isArray(old) ? old.filter((entry) => entry.job?._id !== job._id) : old,
        );
        void queryClient.invalidateQueries({ queryKey: APPLIED_JOBS_KEY });
        toast.success("Application withdrawn", {
          description: "You can apply again any time while the role is open.",
        });
      },
    );
  }

  /** Withdrawing is never participation-locked - only registering is. */
  function handleWithdrawInterest() {
    setWithdrawOpen(false);

    void run(
      "interest",
      () => jobsService.withdrawInterest(job._id),
      () => {
        setInterestOverride(false);
        refreshInterest();
        toast.success("Application withdrawn", {
          description: "You can apply again any time while the role is open.",
        });
      },
    );
  }

  return (
    <>
      <div className="flex flex-col gap-2">
        {imported ? (
          <Button
            size="lg"
            variant={interested ? "outline" : "default"}
            className={interested ? "h-11 w-full" : "h-11 w-full bg-brand-700 text-white"}
            disabled={pending !== null}
            onClick={interested ? () => setWithdrawOpen(true) : handleInterest}
          >
            {pending === "interest" ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : interested ? (
              <Check aria-hidden="true" />
            ) : (
              <Send aria-hidden="true" />
            )}
            {interested ? "Applied ✓ · Withdraw" : "Apply now"}
          </Button>
        ) : (
          <>
            <div className="flex items-center gap-2">
              {hasOffer ? (
                <Button asChild size="lg" className="h-11 flex-1 bg-brand-700 text-white">
                  <Link href="/dashboard/saved?tab=applications">
                    You have an offer · Respond
                  </Link>
                </Button>
              ) : canWithdrawApplication ? (
                // Withdrawing stays possible even after the role closes.
                <Button
                  size="lg"
                  variant="outline"
                  className="h-11 flex-1"
                  disabled={pending !== null}
                  onClick={() => setWithdrawApplicationOpen(true)}
                >
                  {pending === "withdraw" ? (
                    <Loader2 aria-hidden="true" className="animate-spin" />
                  ) : (
                    <Check aria-hidden="true" />
                  )}
                  Applied ✓ · Withdraw
                </Button>
              ) : (
                <Button
                  size="lg"
                  className="h-11 flex-1 bg-brand-700 text-white"
                  disabled={applied || shut || pending !== null}
                  onClick={handleApply}
                >
                  {pending === "apply" ? (
                    <Loader2 aria-hidden="true" className="animate-spin" />
                  ) : applied ? (
                    <Check aria-hidden="true" />
                  ) : null}
                  {shut ? "Application Closed" : applied ? "Applied" : "Apply now"}
                </Button>
              )}
              <JobMenu jobId={job._id} />
            </div>

            {shut ? <p className="text-xs text-muted-foreground">{shutReason}.</p> : null}

            {saved ? null : (
              <Button
                variant="outline"
                size="lg"
                className="h-11 w-full"
                disabled={pending !== null}
                onClick={handleSave}
              >
                {pending === "save" ? (
                  <Loader2 aria-hidden="true" className="animate-spin" />
                ) : (
                  <Bookmark aria-hidden="true" />
                )}
                Save for later
              </Button>
            )}

            {saved ? (
              <p className="flex items-center justify-center gap-1.5 text-sm font-medium text-success">
                <BookmarkCheck aria-hidden="true" className="size-4" />
                Saved
              </p>
            ) : null}
          </>
        )}

        {shareRow}
      </div>

      {imported ? null : (
        <RemoveDialog
          open={withdrawApplicationOpen}
          busy={pending === "withdraw"}
          title="Withdraw your application?"
          description="The employer will no longer see your application. You can apply again later."
          confirmLabel="Withdraw"
          onOpenChange={(next) => (next ? null : setWithdrawApplicationOpen(false))}
          onConfirm={handleWithdrawApplication}
        />
      )}

      {imported ? (
        <RemoveDialog
          open={withdrawOpen}
          busy={pending === "interest"}
          title="Withdraw your application?"
          description="The employer will no longer see your application. You can apply again later."
          confirmLabel="Withdraw"
          onOpenChange={(next) => (next ? null : setWithdrawOpen(false))}
          onConfirm={handleWithdrawInterest}
        />
      ) : null}

      {kyc.fallback}
      {lock.fallback}
    </>
  );
}
