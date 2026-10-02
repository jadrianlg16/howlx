// The roles a user can hold
export type AccessLevel =
  | "consultant"
  | "supervisor"
  | "administrator"
  | "unassigned";

// One row of the user management table
export interface UserTableData {
  id: string; // id in the User table
  consultantId?: number; // consultant id, if they have a consultant row
  firstName: string;
  lastName: string;
  email: string;
  accessLevel: AccessLevel;
  supervisedUsers?: number[]; // consultants they supervise (supervisors only)
}

// A change to one user's access
export interface UserUpdateData {
  userId: string;
  consultantId?: number;
  accessLevel: AccessLevel;
  supervisedUsers?: number[];
}
