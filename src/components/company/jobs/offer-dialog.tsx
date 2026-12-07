"use client";

import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Sending an offer is the step before a hire: if the candidate accepts, they
 * join the company's staff and their current job is ended. It asks first.
 */
export function OfferDialog({
  open,
  onOpenChange,
  onConfirm,
  candidateName,
  jobTitle,
  busy = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  candidateName: string;
  jobTitle: string;
  busy?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (busy ? null : onOpenChange(next))}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Send {candidateName} a job offer?</DialogTitle>
          <DialogDescription>
            {candidateName} will receive an offer for {jobTitle}. If they accept, they&rsquo;ll
            join your staff on Rate&rsquo;O and any current job on their work history will be
            marked as ended. If they don&rsquo;t respond within 14 days, the offer expires.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" size="lg" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button size="lg" disabled={busy} onClick={onConfirm} className="bg-brand-700 text-white">
            {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            Send offer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Small confirm for pulling an open offer back to the shortlist. */
export function WithdrawOfferDialog({
  open,
  onOpenChange,
  onConfirm,
  candidateName,
  busy = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  candidateName: string;
  busy?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (busy ? null : onOpenChange(next))}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Withdraw this offer?</DialogTitle>
          <DialogDescription>
            {candidateName} will be told and moved back to your shortlist.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" size="lg" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" size="lg" disabled={busy} onClick={onConfirm}>
            {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            Withdraw offer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
