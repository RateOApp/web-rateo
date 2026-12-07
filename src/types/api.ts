/**
 * Hand-written mirrors of the server-rateo REST contract.
 * Source of truth: `docs/API_CONTRACT.md` (which mirrors
 * `server-rateo/src/routes/*` and `src/controllers/*`).
 *
 * The backend envelope is FLAT - there is no `{ success, data }` wrapper.
 * Mongo documents are loosely populated, so almost every field is optional and
 * must be narrowed at the render site.
 */

export type Role = 'individual' | 'company';

/** `user.kycStatus` on the raw document. */
export type KycStatus = 'none' | 'pending' | 'verified' | 'rejected';

/** Normalised `user.kyc.status` returned by `GET /users/:id`. */
export type PublicKycStatus = 'approved' | 'pending' | 'rejected' | 'unverified';

/** Participation state machine (server participationService). */
export type ParticipationStatus = 'not_established' | 'current' | 'grace' | 'overdue';

export type ApiMessage = { message: string };

export type Paginated = { page: number; pages: number };

/* -------------------------------------------------------------------------- */
/* Users                                                                      */
/* -------------------------------------------------------------------------- */

export type Experience = {
  _id?: string;
  title?: string;
  company?: string;
  companyId?: string;
  startDate?: string;
  endDate?: string | null;
  current?: boolean;
  description?: string;
  /** Company-confirmed link. Server-owned, like the end-of-contract fields. */
  isVerified?: boolean;
  endedBy?: 'company' | 'employee';
};

export type Education = {
  _id?: string;
  school?: string;
  degree?: string;
  fieldOfStudy?: string;
  startDate?: string;
  endDate?: string | null;
  current?: boolean;
  description?: string;
};

/** Structured location. `country` is 'NG' or a country name when abroad. */
export type LocationDetails = {
  country: string;
  state: string;
  city: string;
  street?: string;
};

export type JobPreferences = {
  categories?: string[];
  jobTitle?: string;
  location?: string;
  minSalary?: number;
  maxSalary?: number;
  minRating?: number;
};

export type Kyc = {
  status?: PublicKycStatus;
  method?: string;
  verifiedAt?: string;
  rejectedReason?: string;
};

export type ContractEndSummary = {
  noticeCount?: number;
  immediateCount?: number;
};

/**
 * One shape for both roles. Only `_id`, `role` and `email` are guaranteed;
 * every other field depends on the endpoint and the account type.
 */
export type User = {
  _id: string;
  role: Role;
  email: string;

  publicId?: string;
  avatar?: string;
  location?: string;
  locationDetails?: LocationDetails;
  phone?: string;
  phone_number?: string;
  website?: string;
  bio?: string;
  isOg?: boolean;
  isVerified?: boolean;
  setupCompleted?: boolean;
  kycStatus?: KycStatus;
  /** Terms the user accepted, and the version the server currently requires (gate when they differ). */
  termsVersion?: string | null;
  termsAcceptedAt?: string | null;
  termsCurrentVersion?: string;
  /** Own profile only: Dojah instant check failed / manual review submitted. */
  kycReview?: { autoCheckFailed: boolean; manualSubmitted: boolean; autoVerified?: boolean };
  kyc?: Kyc;
  overallRating?: number;
  reviewCount?: number;
  topRatedScore?: number;
  participationScore?: number;
  participationStatus?: ParticipationStatus;
  createdAt?: string;
  updatedAt?: string;
  deletionCancelled?: boolean;

  emailEditRequest?: string | null;
  isEmailEditable?: boolean;
  phoneEditRequest?: string | null;
  isPhoneEditable?: boolean;

  /* individual */
  firstName?: string;
  lastName?: string;
  gender?: string;
  dob?: string;
  skills?: string[];
  experience?: Experience[];
  education?: Education[];
  jobPreferences?: JobPreferences;
  jobTitle?: string;
  resume?: string;
  profileCompletion?: {
    complete: boolean;
    done: number;
    total: number;
    items: { key: string; label: string; done: boolean }[];
  } | null;
  savedJobs?: string[];

  /* company */
  companyName?: string;
  industry?: string;
  companySize?: string;
  description?: string;
  candidatePreferences?: Record<string, unknown>;
  isClaimed?: boolean;
  claimStatus?: string;
  contractEndSummary?: ContractEndSummary;
};

/** A `User` known to be a company account. */
export type Company = User & { role: 'company' };

export type UsersResponse = Paginated & { users: User[]; totalCount?: number };

/** `GET /users/top-rated?role=…&limit=…` - server-ranked, no client sort needed. */
export type TopRatedResponse = {
  users: User[];
  role: 'company' | 'individual';
  limit: number;
  generatedAt: string;
};

/**
 * Body of `PUT /users/profile`. Every field is optional - the controller only
 * overwrites what it receives, and ignores fields that do not belong to the
 * caller's role.
 *
 * Two quirks worth remembering:
 * - `address` is a server-side alias for `location` (companies send `address`,
 *   individuals send `location`; the controller writes both to `user.location`).
 * - `setupCompleted` only takes effect when it is exactly `true`.
 */
export type UpdateProfilePayload = {
  firstName?: string;
  lastName?: string;
  location?: string;
  address?: string;
  locationDetails?: LocationDetails;
  experience?: Experience[];
  education?: Education[];
  setupCompleted?: boolean;
  companyName?: string;
  industry?: string;
  description?: string;
  avatar?: string;
  bio?: string;
  website?: string;
  phone?: string;
  skills?: string[];
  gender?: string;
  dob?: string;
  jobPreferences?: JobPreferences;
  companySize?: string;
  jobTitle?: string;
  resume?: string;
};

/** `POST /users/avatar` - the controller returns the Cloudinary URL only. */
export type AvatarUploadResponse = { avatar: string; message?: string };

/**
 * `POST /invitations/company`. The controller answers 201 with the invite, or
 * 200 with `companyExists` when the address already belongs to a registered
 * company - in which case the caller should link to `companyId` instead.
 */
export type CompanyInvitationResponse = {
  message?: string;
  inviteId?: string;
  email?: string;
  expiresAt?: string;
  companyExists?: boolean;
  companyId?: string;
  companyName?: string;
};

/* -------------------------------------------------------------------------- */
/* Jobs                                                                       */
/* -------------------------------------------------------------------------- */

/** The trimmed company projection populated onto native jobs. */
export type JobCompany = {
  _id: string;
  companyName?: string;
  avatar?: string;
  location?: string;
  isClaimed?: boolean;
  claimStatus?: string;
  description?: string;
  website?: string;
  isOg?: boolean;
  overallRating?: number;
};

export type JobApplicantStatus =
  | 'pending'
  | 'reviewed'
  | 'interested'
  | 'shortlisted'
  | 'offered'
  | 'accepted'
  | 'rejected'
  | 'offer_declined'
  | 'offer_expired'
  | 'withdrawn'
  | (string & {});

export type JobApplicant = {
  _id?: string;
  applicant: string | User;
  status?: JobApplicantStatus;
  appliedAt?: string;
};

export type JobStatus = 'open' | 'closed' | (string & {});
export type WorkArrangement = 'Remote' | 'Hybrid' | 'On-site' | (string & {});
export type GenderPreference = 'any' | 'male' | 'female' | (string & {});

/** Native job posted by a Rate O company account. */
export type Job = {
  _id: string;
  /**
   * Human-readable URL segment (`customer-support-rateo`). Assigned once at
   * creation and never changed, so a shared link survives a title edit.
   * Optional: jobs posted before the feature get one lazily on their first
   * fetch by id. Build links with `jobPath()`, never by hand.
   */
  slug?: string;
  isImported?: false;
  title?: string;
  type?: string;
  workArrangement?: WorkArrangement;
  location?: string;
  category?: string;
  genderPreference?: GenderPreference;
  skills?: string[];
  minSalary?: number;
  maxSalary?: number;
  description?: string;
  tasks?: string[];
  perks?: string[];
  deadline?: string;
  minRating?: number;
  status?: JobStatus;
  company?: JobCompany;
  applicants?: JobApplicant[];
  createdAt?: string;
  updatedAt?: string;
};

/** Job scraped from an external board. Carries no company account and no PII. */
export type ImportedJob = {
  _id: string;
  isImported: true;
  title?: string;
  companyName?: string;
  salary?: string;
  employmentType?: string;
  workArrangement?: WorkArrangement;
  location?: string;
  category?: string;
  description?: string;
  deadline?: string;
  interestCount?: number;
  expectationCopy?: string;
  sourceUrl?: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
  /**
   * Only present when the request was authenticated as an INDIVIDUAL - the
   * public (unauthenticated) job fetch never carries it.
   */
  hasRegisteredInterest?: boolean;
  /** Set once the employer joined and the listing became a native `Job`. */
  nativeJobId?: string | null;
  /** True while a claim awaits the company's KYC. Cosmetic only. */
  pendingVerification?: boolean;
};

export type AnyJob = Job | ImportedJob;

/** `POST` / `DELETE /imported-jobs/:id/interest`. */
export type InterestResponse = ApiMessage & {
  interestCount?: number;
  alreadyRegistered?: boolean;
  withdrawn?: boolean;
};

export type JobInterestStatus = 'interested' | 'notified' | 'moved';

export type JobInterest = {
  _id: string;
  status: JobInterestStatus;
  createdAt?: string;
  job: ImportedJob;
};

/** `GET /imported-jobs/interests/mine`. */
export type MyInterestsResponse = { interests: JobInterest[] };

/** What `POST /jobs/intents` (or the `kyc_updated` socket event) applied for a verified user. */
export type JobIntentSummary = {
  saved: { jobId: string; title?: string }[];
  interested: { jobId: string; title?: string }[];
  unavailable: { jobId: string }[];
};

export type StoreIntentsResponse =
  | { applied: JobIntentSummary | null }
  | { stored: true; count: number };

export function isImportedJob(job: AnyJob): job is ImportedJob {
  return job.isImported === true;
}

export type JobsResponse = Paginated & {
  jobs: AnyJob[];
  totalCount?: number;
  categories?: string[];
};

export type JobCategory = { industry: string; count: number };

export type JobCategoriesResponse = { categories: JobCategory[] };

/** `GET /jobs/user/applied` - one entry per application, job embedded. */
export type JobApplication = {
  _id: string;
  status?: JobApplicantStatus;
  appliedAt?: string;
  shortlistedAt?: string | null;
  offeredAt?: string | null;
  offerExpiresAt?: string | null;
  job: Job;
};

/* -------------------------------------------------------------------------- */
/* Reviews                                                                    */
/* -------------------------------------------------------------------------- */

export type Review = {
  _id: string;
  rating?: number;
  comment?: string;
  /** Per-criterion scores; keys double as the display labels. */
  details?: Record<string, number>;
  createdAt?: string;
  isCurrentEmployee?: boolean;
  /** ISO date the sealed review is revealed; null while still employed. */
  revealAt?: string | null;
  /** Same as `isCurrentEmployee` (review is sealed). */
  sealed?: boolean;
  reviewer?: Partial<
    Pick<User, '_id' | 'firstName' | 'lastName' | 'avatar' | 'companyName' | 'role'>
  > & {
    /** Server-provided label; "Verified former employee" for individuals. */
    displayName?: string;
    /** True when the reviewer's identity is withheld. */
    anonymous?: boolean;
  };
};

/** `GET /reviews/:userId` - an array on some deployments, an object on others. */
export type ReviewsResponse =
  | Review[]
  | {
      reviews: Review[];
      averageRating?: number;
      totalReviews?: number;
      detailsBreakdown?: Record<string, number>;
    };

/** Flattens either `GET /reviews/:userId` shape into a plain array. */
export function normaliseReviews(data: ReviewsResponse | null | undefined): Review[] {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.reviews)) return data.reviews;
  return [];
}

/* -------------------------------------------------------------------------- */
/* Auth                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * What the backend returns from a token-issuing auth path.
 * NOTE: the `/api` proxy strips `token` before the body reaches the browser -
 * it is moved into the httpOnly `rateo_token` cookie. Client code therefore
 * sees `ClientAuthResponse`.
 */
export type LoginResponse = User & { token: string };

export type ClientAuthResponse = Omit<LoginResponse, 'token'>;

export type SessionResponse = {
  authenticated: boolean;
  role: Role | null;
  impersonating: boolean;
};

/* -------------------------------------------------------------------------- */
/* Notifications                                                              */
/* -------------------------------------------------------------------------- */

export type Notification = {
  _id: string;
  type?: string;
  title?: string;
  message?: string;
  read?: boolean;
  data?: Record<string, unknown>;
  createdAt?: string;
};

export type NotificationsResponse = Notification[] | { notifications: Notification[] };
