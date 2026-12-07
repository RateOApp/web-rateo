"use client";

import { useState } from "react";
import Link from "next/link";
import { FileText, Loader2, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { RemoveDialog } from "@/components/saved/remove-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CardListSkeleton } from "@/components/shared/card-list-skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { APPLIED_JOBS_KEY, useAppliedJobs } from "@/hooks/use-applied-jobs";
import { JOB_FEED_KEY } from "@/hooks/use-jobs";
import { MY_INTERESTS_KEY, useMyInterests } from "@/hooks/use-my-interests";
import { getApiErrorMessage } from "@/lib/api/client";
import { formatSalaryRange, jobCompanyName } from "@/lib/format";
import { jobPath } from "@/lib/job-path";
import { cn } from "@/lib/utils";
import { jobsService } from "@/services/jobs";
import {
  applicationLabel,
  applicationTone,
  isApplicationRemovable,
  isApplicationWithdrawable,
} from "@/types/dashboard";
import type { JobApplication, JobInterest } from "@/types/api";

const TONE_CLASSES = {
  success: "bg-success/10 text-success",
  muted: "bg-muted text-muted-foreground",
  warning: "bg-accent-50 text-accent-600",
  info: "bg-brand-50 text-brand-700",
  brand: "bg-brand-700 text-white",
} as const;

/** "9 Dec" - offers expire within 14 days, so the year is noise. */
function shortDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

const isOffered = (row: ApplicationRow) =>
  row.kind === "application" && String(row.application.status).toLowerCase() === "offered";

/**
 * One row of the candidate's Applications list. Imported-job interests are
 * shown exactly like applications - the interest flow underneath is unchanged
 * (they still withdraw through the interest endpoint).
 */
export type ApplicationRow =
  | { kind: "application"; key: string; sortAt: number; application: JobApplication }
  | { kind: "interest"; key: string; sortAt: number; interest: JobInterest };

const toTime = (value: string | undefined) => (value ? new Date(value).getTime() || 0 : 0);

/**
 * Applications + interests, newest first. When an imported job converts, the
 * server copies the interest into the native job's applicants, so an interest
 * whose `nativeJobId` is already in the applications is dropped (no duplicate).
 */
export function mergeApplications(
  applications: JobApplication[],
  interests: JobInterest[],
): ApplicationRow[] {
  const nativeJobIds = new Set(applications.map((entry) => entry.job?._id).filter(Boolean));
  const rows: ApplicationRow[] = [
    ...applications.map((application) => ({
      kind: "application" as const,
      key: `application-${application._id}`,
      sortAt: toTime(application.appliedAt),
      application,
    })),
    ...interests
      .filter((interest) => !(interest.job.nativeJobId && nativeJobIds.has(interest.job.nativeJobId)))
      .map((interest) => ({
        kind: "interest" as const,
        key: `interest-${interest._id}`,
        sortAt: toTime(interest.createdAt),
        interest,
      })),
  ];
  // Open offers need an answer, so they float to the top.
  return rows.sort(
    (a, b) => Number(isOffered(b)) - Number(isOffered(a)) || b.sortAt - a.sortAt,
  );
}

type Target =
  | { mode: "clear" | "withdraw" | "accept" | "decline"; application: JobApplication }
  | { mode: "interest"; interest: JobInterest };

export function ApplicationsList() {
  const queryClient = useQueryClient();
  const appliedQuery = useAppliedJobs();
  const interestsQuery = useMyInterests();
  // "clear" = drop a finalized card from my list; "withdraw" = pull an
  // undecided application (the company stops seeing it); "interest" = the same
  // withdraw for an imported-job application.
  const [target, setTarget] = useState<Target | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = mergeApplications(appliedQuery.data ?? [], interestsQuery.data ?? []);

  async function handleConfirm() {
    if (!target || busy) return;
    setBusy(true);
    try {
      if (target.mode === "accept" || target.mode === "decline") {
        const { application, mode } = target;
        const company = jobCompanyName(application.job);
        if (mode === "accept") {
          await jobsService.acceptOffer(application.job._id);
          // Accepting moves employment, so the profile and work history change too.
          void queryClient.invalidateQueries({ queryKey: ["me"] });
          void queryClient.invalidateQueries({ queryKey: ["workHistory"] });
          toast.success(`You've joined ${company}`);
        } else {
          await jobsService.declineOffer(application.job._id);
          toast.success("Offer declined");
        }
        void queryClient.invalidateQueries({ queryKey: APPLIED_JOBS_KEY });
        setTarget(null);
        return;
      }
      if (target.mode === "interest") {
        const { interest } = target;
        await jobsService.withdrawInterest(interest.job._id);
        queryClient.setQueryData<JobInterest[]>(MY_INTERESTS_KEY, (old) =>
          Array.isArray(old) ? old.filter((entry) => entry._id !== interest._id) : old,
        );
        void queryClient.invalidateQueries({ queryKey: JOB_FEED_KEY });
      } else {
        const { application, mode } = target;
        if (mode === "withdraw") {
          await jobsService.withdrawApplication(application.job._id);
        } else {
          await jobsService.clearApplication(application.job._id);
        }
        queryClient.setQueryData<JobApplication[]>(APPLIED_JOBS_KEY, (old) =>
          Array.isArray(old) ? old.filter((entry) => entry._id !== application._id) : old,
        );
      }
      const cleared = target.mode === "clear";
      setTarget(null);
      toast.success(cleared ? "Application removed" : "Application withdrawn");
    } catch (error) {
      const cleared = target.mode === "clear";
      const answering = target.mode === "accept" || target.mode === "decline";
      toast.error(
        getApiErrorMessage(
          error,
          answering ? "Could not update your offer" : cleared ? "Could not remove" : "Could not withdraw",
        ),
      );
      // A 409 (expired / already answered / company unavailable) means the
      // card on screen is stale - close the dialog and show the truth.
      if (answering) setTarget(null);
      // The status may have changed under us (e.g. accepted meanwhile).
      void queryClient.invalidateQueries({
        queryKey: target.mode === "interest" ? MY_INTERESTS_KEY : APPLIED_JOBS_KEY,
      });
    } finally {
      setBusy(false);
    }
  }

  if (appliedQuery.isLoading || interestsQuery.isLoading) return <CardListSkeleton rows={3} />;

  if (!rows.length) {
    return (
      <EmptyState
        icon={FileText}
        title="You don't have any applications yet."
        description="Start applying to jobs to see them here."
        action={
          <Button asChild size="lg" className="h-11 bg-brand-700 text-white">
            <Link href="/dashboard/explore/jobs">Find jobs to apply</Link>
          </Button>
        }
      />
    );
  }

  return (
    <>
      <ul className="flex flex-col gap-3">
        {rows.map((row) =>
          row.kind === "application" ? (
            <ApplicationItem
              key={row.key}
              application={row.application}
              onClear={() => setTarget({ mode: "clear", application: row.application })}
              onWithdraw={() => setTarget({ mode: "withdraw", application: row.application })}
              onAccept={() => setTarget({ mode: "accept", application: row.application })}
              onDecline={() => setTarget({ mode: "decline", application: row.application })}
            />
          ) : (
            <InterestItem
              key={row.key}
              interest={row.interest}
              onWithdraw={() => setTarget({ mode: "interest", interest: row.interest })}
            />
          ),
        )}
      </ul>

      {target?.mode === "accept" ? (
        <AcceptOfferDialog
          busy={busy}
          company={jobCompanyName(target.application.job)}
          onOpenChange={(next) => (next ? null : setTarget(null))}
          onConfirm={() => void handleConfirm()}
        />
      ) : target?.mode === "decline" ? (
        <RemoveDialog
          open
          busy={busy}
          title="Decline this offer?"
          description={`${jobCompanyName(target.application.job)} will be told you declined. This can't be undone.`}
          confirmLabel="Decline offer"
          onOpenChange={(next) => (next ? null : setTarget(null))}
          onConfirm={() => void handleConfirm()}
        />
      ) : target && target.mode !== "clear" ? (
        <RemoveDialog
          open
          busy={busy}
          title="Withdraw your application?"
          description="The employer will no longer see your application. You can apply again later."
          confirmLabel="Withdraw"
          onOpenChange={(next) => (next ? null : setTarget(null))}
          onConfirm={() => void handleConfirm()}
        />
      ) : (
        <RemoveDialog
          open={target !== null}
          busy={busy}
          onOpenChange={(next) => (next ? null : setTarget(null))}
          onConfirm={() => void handleConfirm()}
        />
      )}
    </>
  );
}

function AcceptOfferDialog({
  company,
  busy,
  onOpenChange,
  onConfirm,
}: {
  company: string;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open onOpenChange={(next) => (busy ? null : onOpenChange(next))}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Accept this offer and join {company}?</DialogTitle>
          <DialogDescription>
            {company} will be added to your work history as your current job, and any current job
            on your work history will be marked as ended. To leave later, you&rsquo;ll need to
            resign from your work history.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" size="lg" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="lg" disabled={busy} onClick={onConfirm} className="bg-brand-700 text-white">
            {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            Yes, join {company}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StatusPill({ tone, label }: { tone: keyof typeof TONE_CLASSES; label: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
        TONE_CLASSES[tone],
      )}
    >
      {label}
    </span>
  );
}

function WithdrawButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={`Withdraw application for ${title}`}
      onClick={onClick}
    >
      Withdraw
    </Button>
  );
}

function ApplicationItem({
  application,
  onClear,
  onWithdraw,
  onAccept,
  onDecline,
}: {
  application: JobApplication;
  onClear: () => void;
  onWithdraw: () => void;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const job = application.job;
  const title = job.title?.trim() || "this role";
  const salary = formatSalaryRange(job.minSalary, job.maxSalary);
  const status = String(application.status ?? "").toLowerCase();

  if (status === "offered") {
    const company = jobCompanyName(job);
    const respondBy = shortDate(application.offerExpiresAt);
    return (
      <li className="flex flex-col gap-3 rounded-2xl border-2 border-brand-700 bg-brand-50 p-4">
        <div className="flex items-center gap-3">
          <UserAvatar
            user={{ companyName: company, avatar: job.company?.avatar }}
            size="lg"
            className="shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="font-bold text-brand-900">Job offer from {company}</p>
            <Link
              href={jobPath(job)}
              className="block truncate rounded text-sm font-semibold text-brand-700 transition-colors hover:text-brand-900 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {job.title?.trim() || "Untitled role"}
            </Link>
            {respondBy ? (
              <p className="text-sm text-muted-foreground">Respond by {respondBy}</p>
            ) : null}
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="lg"
            className="flex-1 bg-white"
            aria-label={`Decline offer for ${title}`}
            onClick={onDecline}
          >
            Decline
          </Button>
          <Button
            size="lg"
            className="flex-1 bg-brand-700 text-white"
            aria-label={`Accept offer for ${title}`}
            onClick={onAccept}
          >
            Accept offer
          </Button>
        </div>
      </li>
    );
  }

  return (
    <li className="flex items-center gap-3 rounded-2xl border border-border bg-white p-4">
      <UserAvatar
        user={{ companyName: jobCompanyName(job), avatar: job.company?.avatar }}
        size="lg"
        className="shrink-0"
      />

      <div className="min-w-0 flex-1">
        <Link
          href={jobPath(job)}
          className="block truncate rounded font-semibold text-brand-900 transition-colors hover:text-brand-700 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {job.title?.trim() || "Untitled role"}
        </Link>
        <p className="truncate text-sm text-muted-foreground">{jobCompanyName(job)}</p>
        <p className="mt-1 text-sm font-semibold text-brand-900">
          {salary}
          {salary === "Negotiable" ? null : (
            <span className="font-medium text-muted-foreground">/month</span>
          )}
        </p>
        {job.type?.trim() ? (
          <Badge variant="secondary" className="mt-2">
            {job.type.trim()}
          </Badge>
        ) : null}
        {status === "shortlisted" ? (
          <p className="mt-2 text-xs text-muted-foreground">
            The employer is considering you. This isn&rsquo;t a job offer yet.
          </p>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-col items-end gap-2">
        <StatusPill tone={applicationTone(application.status)} label={applicationLabel(application.status)} />
        {isApplicationRemovable(application.status) ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove application for ${title}`}
            onClick={onClear}
          >
            <Trash2 aria-hidden="true" className="size-4" />
          </Button>
        ) : null}
        {isApplicationWithdrawable(application.status) ? (
          <WithdrawButton title={title} onClick={onWithdraw} />
        ) : null}
      </div>
    </li>
  );
}

/** Imported-job application. 'notified' / 'moved' mean the employer has it. */
function InterestItem({ interest, onWithdraw }: { interest: JobInterest; onWithdraw: () => void }) {
  const job = interest.job;
  const reviewed = interest.status === "notified" || interest.status === "moved";
  const salary = job.salary?.trim() || "Negotiable";

  return (
    <li className="flex items-center gap-3 rounded-2xl border border-border bg-white p-4">
      <UserAvatar user={{ companyName: job.companyName }} size="lg" className="shrink-0" />

      <div className="min-w-0 flex-1">
        <Link
          href={`/jobs/${job.nativeJobId ?? job._id}`}
          className="block truncate rounded font-semibold text-brand-900 transition-colors hover:text-brand-700 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {job.title?.trim() || "Untitled role"}
        </Link>
        <p className="truncate text-sm text-muted-foreground">
          {job.companyName?.trim() || "Company"}
        </p>
        <p className="mt-1 text-sm font-semibold text-brand-900">{salary}</p>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-2">
        <StatusPill
          tone={reviewed ? "success" : "warning"}
          label={reviewed ? "Reviewed" : "Pending"}
        />
        <WithdrawButton title={job.title?.trim() || "this role"} onClick={onWithdraw} />
      </div>
    </li>
  );
}
