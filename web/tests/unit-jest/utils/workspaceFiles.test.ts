import { describe, expect, it } from "@jest/globals";

import type { FileData } from "@/app/utils/types/main";
import { addFile } from "@/app/utils/workspaceFiles";

const file = (id: string, savedCallId?: number) =>
  ({ id, savedCallId }) as FileData;
const ids = (files: FileData[]) => files.map((f) => f.id);

describe("addFile", () => {
  it("gives up saved calls before an unsaved analysis", () => {
    const open = [file("unsaved"), file("saved-1"), file("filed", 7)];
    expect(ids(addFile(open, file("saved-2"), 3))).toEqual([
      "unsaved",
      "filed",
      "saved-2",
    ]);
  });

  it("drops the oldest when nothing is saved", () => {
    const open = [file("a"), file("b")];
    expect(ids(addFile(open, file("saved-9"), 2))).toEqual(["b", "saved-9"]);
  });

  it("never lists the same call twice", () => {
    const open = [file("a"), file("b")];
    expect(ids(addFile(open, file("a"), 5))).toEqual(["b", "a"]);
  });
});
