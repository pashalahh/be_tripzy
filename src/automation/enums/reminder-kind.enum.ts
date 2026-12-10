export enum ReminderKind {
  H7 = 'H7',
  H3 = 'H3',
  H1 = 'H1',
}

// Berapa hari sebelum berangkat setiap pengingat dikirim
export const REMINDER_DAYS: Record<ReminderKind, number> = {
  [ReminderKind.H7]: 7,
  [ReminderKind.H3]: 3,
  [ReminderKind.H1]: 1,
};
