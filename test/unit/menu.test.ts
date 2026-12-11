import { describe, expect, test } from "bun:test";
import { fileMenuItems, menuActionFor } from "../../src/bun/menu";
import type { MenuAction } from "../../src/shared/types";

describe("menuActionFor", () => {
	test("maps each File menu action id", () => {
		expect(menuActionFor("add-repo")).toBe("add-repo");
		expect(menuActionFor("refresh")).toBe("refresh");
		expect(menuActionFor("fetch-all")).toBe("fetch-all");
	});

	test("returns null for unknown and missing ids", () => {
		expect(menuActionFor("open-project")).toBeNull();
		expect(menuActionFor(undefined)).toBeNull();
	});

	test("every File menu action id maps to a MenuAction", () => {
		for (const item of fileMenuItems) {
			const action: MenuAction | null = menuActionFor(item.action);
			expect(action).toBe(item.action);
		}
	});
});
