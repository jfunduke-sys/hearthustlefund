export type ParticipantAccessRevokeRunResult = {
  fundraisersScanned: number;
  fundraisersRevoked: number;
  participantsUnlinked: number;
  errors: string[];
};

/**
 * Participant accounts stay active after a fundraiser ends. Closed items hide
 * from the participant app 10 days after close. This job no longer unlinks or
 * deletes participant logins.
 */
export async function runParticipantAccessRevoke(): Promise<ParticipantAccessRevokeRunResult> {
  return {
    fundraisersScanned: 0,
    fundraisersRevoked: 0,
    participantsUnlinked: 0,
    errors: [],
  };
}
