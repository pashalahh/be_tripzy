// OPEN -> AWARDED (Wisatawan memilih penawaran) | EXPIRED (lewat expires_at) | CANCELLED (dibatalkan Wisatawan)
export enum TripRequestStatus {
  OPEN = 'OPEN',
  AWARDED = 'AWARDED',
  EXPIRED = 'EXPIRED',
  CANCELLED = 'CANCELLED',
}

// SUBMITTED -> ACCEPTED | REJECTED | WITHDRAWN (ditarik Biro) | EXPIRED
export enum TripOfferStatus {
  SUBMITTED = 'SUBMITTED',
  ACCEPTED = 'ACCEPTED',
  REJECTED = 'REJECTED',
  WITHDRAWN = 'WITHDRAWN',
  EXPIRED = 'EXPIRED',
}
