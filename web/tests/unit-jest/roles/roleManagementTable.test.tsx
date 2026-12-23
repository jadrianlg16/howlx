/**
 * @jest-environment jsdom
 */
import {
  expect,
  describe,
  it,
  jest,
  beforeEach,
  afterEach,
} from "@jest/globals";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type {
  UserTableData,
  UserUpdateData,
} from "@/app/utils/types/roleManagementType";

/**
 * Assigning a supervisor's team.
 *
 * Saving replaces the whole team with what is ticked, so the modal must never
 * be saveable while the ticks are not the supervisor's real team: still
 * loading, failed to load, or left over from the supervisor opened before.
 */

const getAllUsers = jest.fn<() => Promise<UserTableData[]>>();
const getSupervisedUsers = jest.fn<(id: number) => Promise<number[]>>();
const updateUserAccess =
  jest.fn<(update: UserUpdateData) => Promise<UserTableData>>();
jest.mock("@/app/utils/services/roleManagementService", () => ({
  getAllUsers: () => getAllUsers(),
  getSupervisedUsers: (id: number) => getSupervisedUsers(id),
  updateUserAccess: (update: UserUpdateData) => updateUserAccess(update),
}));

const toastError = jest.fn();
jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: { error: (message: string) => toastError(message) },
}));

import UserManagementTable from "@/app/_components/roles/roleManagementTable";

const user = (
  id: string,
  consultantId: number | undefined,
  accessLevel: UserTableData["accessLevel"],
): UserTableData => ({
  id,
  consultantId,
  firstName: id,
  lastName: "Test",
  email: `${id}@example.com`,
  accessLevel,
});

const USERS = [
  user("sofia", 2, "supervisor"),
  user("saul", 5, "supervisor"),
  user("ana", 3, "consultant"),
  user("beto", 4, "consultant"),
];

/** A promise the test settles when it wants to. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const save = () => screen.getByTestId<HTMLButtonElement>("modal-save-btn");
const tick = (consultantId: number) =>
  screen.getByTestId<HTMLInputElement>(`consultant-checkbox-${consultantId}`);
const openTeamOf = (id: string) =>
  fireEvent.click(screen.getByTestId(`manage-supervised-btn-${id}`));

async function renderTable() {
  render(<UserManagementTable />);
  await screen.findByTestId("users-table");
}

beforeEach(() => {
  jest.clearAllMocks();
  getAllUsers.mockResolvedValue(USERS);
  updateUserAccess.mockImplementation(async (update) => ({
    ...USERS.find((u) => u.id === update.userId)!,
    accessLevel: update.accessLevel,
  }));
  // The component logs each failure these cases provoke.
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("a supervisor's team", () => {
  it("cannot be saved until the current one has loaded", async () => {
    const team = deferred<number[]>();
    getSupervisedUsers.mockReturnValue(team.promise);
    await renderTable();

    openTeamOf("sofia");
    expect(screen.getByTestId("team-loading")).toBeTruthy();
    expect(save().disabled).toBe(true);
    expect(tick(3).disabled).toBe(true);
    fireEvent.click(save());
    expect(updateUserAccess).not.toHaveBeenCalled();

    team.resolve([3]);
    await waitFor(() => expect(save().disabled).toBe(false));
    expect(tick(3).checked).toBe(true);
    expect(tick(4).checked).toBe(false);

    fireEvent.click(save());
    await waitFor(() =>
      expect(screen.queryByTestId("supervised-users-modal")).toBeNull(),
    );
    expect(updateUserAccess).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "sofia", supervisedUsers: [3] }),
    );
  });

  it("cannot be saved when it failed to load, and can be asked for again", async () => {
    getSupervisedUsers.mockRejectedValueOnce(new Error("HTTP 500"));
    await renderTable();

    openTeamOf("sofia");
    await screen.findByTestId("team-error");
    expect(save().disabled).toBe(true);
    fireEvent.click(save());
    expect(updateUserAccess).not.toHaveBeenCalled();

    getSupervisedUsers.mockResolvedValueOnce([3, 4]);
    fireEvent.click(screen.getByTestId("team-retry-btn"));
    await waitFor(() => expect(save().disabled).toBe(false));
    expect(screen.queryByTestId("team-error")).toBeNull();
    expect([tick(3).checked, tick(4).checked]).toEqual([true, true]);
  });

  it("blocks saving the same way when the role is picked from the list", async () => {
    getSupervisedUsers.mockRejectedValueOnce(new Error("HTTP 500"));
    await renderTable();

    fireEvent.change(screen.getByTestId("access-level-select-ana"), {
      target: { value: "supervisor" },
    });
    await screen.findByTestId("team-error");
    expect(save().disabled).toBe(true);
  });

  it("never shows the ticks of the supervisor opened before", async () => {
    const saul = deferred<number[]>();
    getSupervisedUsers.mockImplementation(async (id) =>
      id === 2 ? [3] : saul.promise,
    );
    await renderTable();

    openTeamOf("sofia");
    await waitFor(() => expect(tick(3).checked).toBe(true));
    fireEvent.click(screen.getByTestId("modal-cancel-btn"));

    openTeamOf("saul");
    expect(tick(3).checked).toBe(false);
    saul.reject(new Error("HTTP 500"));
    await screen.findByTestId("team-error");
    expect(tick(3).checked).toBe(false);
  });

  it("drops an answer that arrives after another supervisor was opened", async () => {
    const sofia = deferred<number[]>();
    getSupervisedUsers.mockImplementation(async (id) =>
      id === 2 ? sofia.promise : [4],
    );
    await renderTable();

    openTeamOf("sofia");
    fireEvent.click(screen.getByTestId("modal-cancel-btn"));
    openTeamOf("saul");
    await waitFor(() => expect(tick(4).checked).toBe(true));

    sofia.resolve([3]);
    await sofia.promise;
    await waitFor(() => expect(save().disabled).toBe(false));
    expect([tick(3).checked, tick(4).checked]).toEqual([false, true]);
  });

  it("needs no lookup for someone who has no consultant row yet", async () => {
    getAllUsers.mockResolvedValue([
      ...USERS,
      user("nueva", undefined, "unassigned"),
    ]);
    await renderTable();

    fireEvent.change(screen.getByTestId("access-level-select-nueva"), {
      target: { value: "supervisor" },
    });
    expect(getSupervisedUsers).not.toHaveBeenCalled();
    expect(save().disabled).toBe(false);
  });
});

describe("a refused change", () => {
  it("is announced, and leaves the table in place", async () => {
    updateUserAccess.mockRejectedValue(
      new Error("No se puede quitar el rol de administrador."),
    );
    await renderTable();

    fireEvent.change(screen.getByTestId("access-level-select-ana"), {
      target: { value: "unassigned" },
    });
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "No se puede quitar el rol de administrador.",
      ),
    );
    expect(screen.getByTestId("users-table")).toBeTruthy();
    expect(screen.queryByTestId("error-message")).toBeNull();
  });

  it("keeps the modal and its ticks, so the team can be saved again", async () => {
    getSupervisedUsers.mockResolvedValue([3]);
    updateUserAccess.mockRejectedValueOnce(new Error("Error del servidor"));
    await renderTable();

    openTeamOf("sofia");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(tick(4));
    fireEvent.click(save());
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    await waitFor(() => expect(save().disabled).toBe(false));
    expect([tick(3).checked, tick(4).checked]).toEqual([true, true]);
  });
});
