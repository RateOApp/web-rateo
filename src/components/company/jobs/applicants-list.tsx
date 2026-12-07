"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Pencil, Users } from "lucide-react";
import { toast } from "sonner";

import { ApplicantRow } from "@/components/company/jobs/applicant-row";
import { OfferDialog, WithdrawOfferDialog } from "@/components/company/jobs/offer-dialog";
import { useKycGate, useParticipationLock } from "@/components/dashboard/dashboard-providers";
import { BulletList } from "@/components/shared/bullet-list";
import { CardListSkeleton } from "@/components/shared/card-list-skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { jobApplicantsKey, useJobApplicants } from "@/hooks/use-job-applicants";
import { useJob } from "@/hooks/use-jobs";
import { getApiErrorMessage } from "@/lib/api/errors";
import { formatDate, formatSalaryRange } from "@/lib/format";
import { cn } from "@/lib/utils";
import { jobsService } from "@/services/jobs";
import { isImportedJob, type Job } from "@/types/api";
import type { ApplicantStatusUpdate, JobApplicantRow } from "@/types/company-jobs";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "shortlisted", label: "Shortlisted" },
  { value: "offered", label: "Offer sent" },
  { value: "accepted", label: "Hired" },
  { value: "closed", label: "Closed" },
] as const;

type Filter = (typeof FILTERS)[number]["value"];

/** Collapse the stored statuses into the filter buckets. */
function bucketOf(status: string | undefined): Exclude<Filter, "all"> | "other" {
  switch (status ?? "pending") {
    case "pending":
    case "interested":
    case "reviewed":
      return "pending";
    case "shortlisted":
      return "shortlisted";
    case "offered":
      return "offered";
    case "accepted":
      return "accepted";
    case "rejected":
    case "offer_declined":
    case "offer_expired":
      return "closed";
    default:
      return "other";
  }
}

type PendingOffer = { applicantId: string; name: string };

function applicantName(row: { applicant: { firstName?: string; lastName?: string } }) {
  return (
    [row.applicant.firstName, row.applicant.lastName].filter(Boolean).join(" ").trim() ||
    "Candidate"
  );
}

function JobSummary({ job, applicants }: { job: Job; applicants: number }) {
  const salary = formatSalaryRange(job.minSalary, job.maxSalary);
  const deadline = formatDate(job.deadline);
  const [showDetails, setShowDetails] = useState(false);

  // What the candidate sees on the public page - the owner had no way to read
  // it back here without opening the edit form.
  const tasks = (job.tasks ?? []).filter((task) => task?.trim());
  const perks = (job.perks ?? []).filter((perk) => perk?.trim());

  return (
    <div className="rounded-2xl border border-brand-100 bg-brand-50 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-brand-900">
            {job.title?.trim() || "Untitled role"}
          </h2>
          <p className="mt-1 text-sm font-semibold text-brand-900">
            {salary}
            {salary === "Negotiable" ? null : (
              <span className="font-medium text-muted-foreground">/month</span>
            )}
          </p>
          <p className="text-sm text-muted-foreground">
            Deadline: {deadline ?? "No deadline"}
          </p>
        </div>

        <Button asChild variant="ghost" size="icon-sm" className="shrink-0 text-brand-700">
          <Link href={`/dashboard/jobs/${job._id}/edit`} aria-label="Edit this job">
            <Pencil aria-hidden="true" />
          </Link>
        </Button>
      </div>

      <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-sm font-semibold text-brand-900">
        <Users aria-hidden="true" className="size-4" />
        {applicants} Applicant{applicants === 1 ? "" : "s"}
      </span>

      <div className="mt-3">
        <button
          type="button"
          aria-expanded={showDetails}
          onClick={() => setShowDetails((previous) => !previous)}
          className="inline-flex items-center gap-1 rounded text-sm font-medium text-brand-700 transition-colors hover:text-brand-900 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {showDetails ? "Hide job details" : "View job details"}
          {showDetails ? (
            <ChevronUp aria-hidden="true" className="size-4" />
          ) : (
            <ChevronDown aria-hidden="true" className="size-4" />
          )}
        </button>

        {showDetails ? (
          <div className="mt-3 flex flex-col gap-4 border-t border-brand-100 pt-3">
            <section>
              <h3 className="text-sm font-semibold text-brand-900">Job Description</h3>
              <p className="mt-2 text-sm whitespace-pre-line text-muted-foreground">
                {job.description?.trim() || "No description provided."}
              </p>
            </section>

            {tasks.length ? (
              <section>
                <h3 className="text-sm font-semibold text-brand-900">Tasks</h3>
                <div className="mt-2">
                  <BulletList items={tasks} />
                </div>
              </section>
            ) : null}

            {perks.length ? (
              <section>
                <h3 className="text-sm font-semibold text-brand-900">Perks</h3>
                <div className="mt-2">
                  <BulletList items={perks} />
                </div>
              </section>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * The applicants list for one job.
 *
 * Status changes are optimistic against `['jobApplicants', id]` and roll back
 * on failure. Pipeline: pending -> shortlisted -> offered -> (candidate accepts
 * = hired). Sending an offer asks first and pre-empts a KYC / overdue
 * participation gate; the company never sends 'accepted'.
 */
export function ApplicantsList({ jobId }: { jobId: string }) {
  const queryClient = useQueryClient();
  const kyc = useKycGate();
  const lock = useParticipationLock();

  const jobQuery = useJob(jobId);
  const { data, isLoading, isError } = useJobApplicants(jobId);

  const [filter, setFilter] = useState<Filter>("all");
  const [pendingOffer, setPendingOffer] = useState<PendingOffer | null>(null);
  const [pendingWithdraw, setPendingWithdraw] = useState<PendingOffer | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const rows = useMemo(
    () => (data ?? []).filter((row): row is JobApplicantRow & { applicant: NonNullable<JobApplicantRow["applicant"]> } => Boolean(row.applicant)),
    [data],
  );

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: rows.length };
    for (const row of rows) {
      const bucket = bucketOf(row.status);
      map[bucket] = (map[bucket] ?? 0) + 1;
    }
    return map;
  }, [rows]);

  const visible = useMemo(
    () => (filter === "all" ? rows : rows.filter((row) => bucketOf(row.status) === filter)),
    [rows, filter],
  );

  const mutation = useMutation({
    mutationFn: ({
      applicantId,
      status,
    }: {
      applicantId: string;
      status: ApplicantStatusUpdate;
      name: string;
      withdraw?: boolean;
    }) => jobsService.updateApplicantStatus(jobId, applicantId, status),

    onMutate: async ({ applicantId, status }) => {
      setBusyId(applicantId);
      const key = jobApplicantsKey(jobId);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<JobApplicantRow[]>(key);
      queryClient.setQueryData<JobApplicantRow[]>(key, (old) =>
        (old ?? []).map((row) =>
          row.applicant?._id === applicantId ? { ...row, status } : row,
        ),
      );
      return { previous };
    },

    onSuccess: (_data, { status, name, withdraw }) => {
      if (status === "shortlisted") {
        toast.success(
          withdraw
            ? `Offer to ${name} withdrawn. They're back on your shortlist.`
            : `${name} shortlisted. We've let them know.`,
        );
      } else if (status === "offered") {
        toast.success(`Offer sent to ${name}.`);
      }
    },

    onError: (error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(jobApplicantsKey(jobId), context.previous);
      }
      // A 403 `PARTICIPATION_OVERDUE` already opened the lock dialog through
      // the axios interceptor; the message still needs saying.
      toast.error(getApiErrorMessage(error, "Failed to update status"));
    },

    onSettled: () => {
      setBusyId(null);
      void queryClient.invalidateQueries({ queryKey: jobApplicantsKey(jobId) });
      void queryClient.invalidateQueries({ queryKey: ["companyEmployees"] });
    },
  });

  function handleOfferRequest(applicantId: string, name: string) {
    if (!kyc.requireVerified()) return;
    if (lock.isOverdue) {
      lock.open();
      return;
    }
    setPendingOffer({ applicantId, name });
  }

  function confirmOffer() {
    const target = pendingOffer;
    setPendingOffer(null);
    if (!target) return;
    mutation.mutate({ applicantId: target.applicantId, name: target.name, status: "offered" });
  }

  function confirmWithdraw() {
    const target = pendingWithdraw;
    setPendingWithdraw(null);
    if (!target) return;
    // Back to the shortlist: 'shortlisted' from 'offered' withdraws the offer.
    mutation.mutate({
      applicantId: target.applicantId,
      name: target.name,
      status: "shortlisted",
      withdraw: true,
    });
  }

  const job = jobQuery.data && !isImportedJob(jobQuery.data) ? jobQuery.data : null;

  return (
    <div className="flex flex-col gap-4">
      {job ? (
        <JobSummary job={job} applicants={rows.length} />
      ) : (
        <Skeleton className="h-36 rounded-2xl" />
      )}

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter applicants">
        {FILTERS.map((entry) => {
          const active = filter === entry.value;
          const count = counts[entry.value] ?? 0;
          return (
            <button
              key={entry.value}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(entry.value)}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                active
                  ? "border-brand-700 bg-brand-700 text-white"
                  : "border-border bg-white text-brand-900 hover:bg-muted",
              )}
            >
              {entry.label}
              {count > 0 ? <span className="ml-1.5 tabular-nums">{count}</span> : null}
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <CardListSkeleton rows={3} />
      ) : isError ? (
        <EmptyState
          icon={Users}
          title="Something went wrong"
          description="We couldn't load the applicants for this job. Check your connection and try again."
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={Users}
          title={
            rows.length === 0
              ? "No applicants yet"
              : `No ${FILTERS.find((entry) => entry.value === filter)?.label.toLowerCase() ?? ""} applicants`
          }
          description={
            rows.length === 0
              ? "Applicants will show up here as soon as they apply."
              : "Nothing in this filter right now."
          }
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((row) => {
            const name = applicantName(row);
            return (
              <ApplicantRow
                key={row.applicant._id}
                jobId={jobId}
                applicant={row.applicant}
                status={row.status ?? "pending"}
                employmentEnded={Boolean(row.employmentEnded)}
                offerExpiresAt={row.offerExpiresAt}
                busy={busyId === row.applicant._id}
                onShortlist={() =>
                  mutation.mutate({ applicantId: row.applicant._id, name, status: "shortlisted" })
                }
                onSendOffer={() => handleOfferRequest(row.applicant._id, name)}
                onWithdrawOffer={() => setPendingWithdraw({ applicantId: row.applicant._id, name })}
                onReject={() =>
                  // 'rejected' is the value the server and every list filter use.
                  mutation.mutate({ applicantId: row.applicant._id, name, status: "rejected" })
                }
              />
            );
          })}
        </ul>
      )}

      <OfferDialog
        open={pendingOffer !== null}
        onOpenChange={(next) => (next ? null : setPendingOffer(null))}
        onConfirm={confirmOffer}
        candidateName={pendingOffer?.name ?? "this candidate"}
        jobTitle={job?.title?.trim() || "this role"}
        busy={mutation.isPending}
      />

      <WithdrawOfferDialog
        open={pendingWithdraw !== null}
        onOpenChange={(next) => (next ? null : setPendingWithdraw(null))}
        onConfirm={confirmWithdraw}
        candidateName={pendingWithdraw?.name ?? "This candidate"}
        busy={mutation.isPending}
      />
    </div>
  );
}
