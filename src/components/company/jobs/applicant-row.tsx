"use client";

import Link from "next/link";
import { Loader2, Star, X } from "lucide-react";

import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { formatRating, hasRating } from "@/lib/rating";
import { cn } from "@/lib/utils";
import type { ApplicantStatus, JobApplicantProfile } from "@/types/company-jobs";

const STATUS_CLASSES: Record<string, string> = {
  accepted: "bg-success/10 text-success",
  rejected: "bg-muted text-muted-foreground",
  offer_declined: "bg-muted text-muted-foreground",
  offer_expired: "bg-muted text-muted-foreground",
  shortlisted: "bg-brand-50 text-brand-700",
  offered: "bg-brand-100 text-brand-900",
};

const STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  shortlisted: "Shortlisted",
  offered: "Offer sent",
  accepted: "Hired",
  rejected: "Rejected",
  offer_declined: "Offer declined",
  offer_expired: "Offer expired",
};

function statusPill(status: string) {
  return STATUS_CLASSES[status] ?? "bg-accent-50 text-accent-600";
}

function shortDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/**
 * One applicant. The controls depend on where the application sits in the
 * pipeline: pending -> shortlist, shortlisted -> send offer, offered ->
 * withdraw offer, declined/expired -> send a new offer. Hired / rejected rows
 * just show their badge.
 *
 * The name links into the shared talent page with `?job=&from=applicants`, so
 * that screen can offer "Reject" for this application and route back here.
 */
export function ApplicantRow({
  jobId,
  applicant,
  status,
  employmentEnded = false,
  offerExpiresAt,
  busy = false,
  onShortlist,
  onSendOffer,
  onWithdrawOffer,
  onReject,
}: {
  jobId: string;
  applicant: JobApplicantProfile;
  status: ApplicantStatus;
  employmentEnded?: boolean;
  offerExpiresAt?: string | null;
  busy?: boolean;
  onShortlist: () => void;
  onSendOffer: () => void;
  onWithdrawOffer: () => void;
  onReject: () => void;
}) {
  const name =
    [applicant.firstName, applicant.lastName].filter(Boolean).join(" ").trim() || "Candidate";
  const title = applicant.title?.trim() || "Job Seeker";
  const rating = applicant.overallRating;

  // Legacy 'interested' / 'reviewed' rows are plain pending applications.
  const stage = status === "interested" || status === "reviewed" ? "pending" : status;
  const expires = stage === "offered" ? shortDate(offerExpiresAt) : null;

  const rejectButton = (
    <Button
      type="button"
      variant="outline"
      size="icon"
      disabled={busy}
      aria-label={stage === "pending" ? `Decline ${name}` : `Reject ${name}`}
      onClick={onReject}
      className="border-destructive/40 text-destructive hover:bg-destructive/5"
    >
      <X aria-hidden="true" />
    </Button>
  );

  const offerButton = (label: string) => (
    <Button
      type="button"
      size="sm"
      disabled={busy}
      aria-label={`${label} to ${name}`}
      onClick={onSendOffer}
      className="bg-brand-700 text-white"
    >
      {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
      {label}
    </Button>
  );

  const badge =
    stage === "pending" ? null : (
      <span
        className={cn(
          "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold",
          employmentEnded && stage === "accepted"
            ? "bg-muted text-muted-foreground"
            : statusPill(stage),
        )}
      >
        {employmentEnded && stage === "accepted"
          ? "Contract ended"
          : stage === "offered"
            ? `Offer sent${expires ? ` · expires ${expires}` : ""}`
            : (STATUS_LABELS[stage] ?? stage)}
      </span>
    );

  return (
    <li className="relative flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-white p-4">
      <UserAvatar
        user={{ firstName: applicant.firstName, lastName: applicant.lastName, avatar: applicant.avatar }}
        size="lg"
        className="shrink-0"
      />

      <div className="min-w-32 flex-1">
        <Link
          href={`/dashboard/talent/${applicant._id}?job=${jobId}&from=applicants`}
          className="block truncate rounded font-semibold text-brand-900 transition-colors after:absolute after:inset-0 hover:text-brand-700 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {name}
        </Link>
        <p className="flex min-w-0 items-center gap-1.5 truncate text-sm text-muted-foreground">
          <span className="truncate">{title}</span>
          <span aria-hidden="true">•</span>
          <span className="inline-flex shrink-0 items-center gap-0.5">
            <Star
              aria-hidden="true"
              className={cn(
                "size-3.5",
                hasRating(rating) ? "fill-star text-star" : "text-gray-400/60",
              )}
            />
            {formatRating(rating)}
          </span>
        </p>
      </div>

      <div className="relative z-10 flex shrink-0 flex-col items-end gap-2">
        {badge}

        {stage === "pending" ? (
          <div className="flex items-center gap-2">
            {rejectButton}
            <Button
              type="button"
              size="sm"
              disabled={busy}
              aria-label={`Shortlist ${name}`}
              onClick={onShortlist}
              className="bg-brand-700 text-white"
            >
              {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              Shortlist
            </Button>
          </div>
        ) : null}

        {stage === "shortlisted" ? (
          <div className="flex items-center gap-2">
            {rejectButton}
            {offerButton("Send offer")}
          </div>
        ) : null}

        {stage === "offered" ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            aria-label={`Withdraw offer to ${name}`}
            onClick={onWithdrawOffer}
          >
            {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            Withdraw offer
          </Button>
        ) : null}

        {stage === "offer_declined" || stage === "offer_expired" ? (
          <div className="flex items-center gap-2">
            {rejectButton}
            {offerButton("Send new offer")}
          </div>
        ) : null}
      </div>
    </li>
  );
}
