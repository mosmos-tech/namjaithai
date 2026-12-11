import { describe, expect, it } from "vitest";
import {
  ADMIN_USER_FILTERS,
  ADMIN_USER_FILTER_LABELS,
  ADMIN_USER_MAX_PAGE,
  ADMIN_USER_PAGE_SIZE,
  ADMIN_USER_PICKER_LIMIT,
  canCommitPickerSelection,
  clampPage,
  escapeIlikePattern,
  formatUserRangeLabel,
  pageRange,
  parseAdminUserPickerQuery,
  parseAdminUserQuery,
  shouldSearchAllRoles,
} from "./user-list-query";

describe("parseAdminUserQuery", () => {
  it("uses STAFF, page 1, pageSize 20, includeUsers true by default", () => {
    expect(parseAdminUserQuery(new URLSearchParams())).toEqual({
      q: "",
      filter: "STAFF",
      page: 1,
      pageSize: ADMIN_USER_PAGE_SIZE,
      includeUsers: true,
    });
  });

  it("clamps invalid page, pageSize, unknown filter, and truncates long q to 100 chars", () => {
    const qLong = "ก".repeat(140);
    const parsed = parseAdminUserQuery(
      new URLSearchParams({
        q: `  ${qLong}  `,
        filter: "HACK",
        page: "-3",
        pageSize: "999",
        includeUsers: "0",
      }),
    );
    expect(parsed).toEqual({
      q: "ก".repeat(100),
      filter: "STAFF",
      page: 1,
      pageSize: 50,
      includeUsers: false,
    });
  });

  it("handles NaN, trailing garbage, huge overflow page, and zero bounds cleanly", () => {
    expect(
      parseAdminUserQuery(new URLSearchParams({ page: "abc", pageSize: "0" })),
    ).toMatchObject({ page: 1, pageSize: ADMIN_USER_PAGE_SIZE });
    expect(
      parseAdminUserQuery(new URLSearchParams({ page: "2abc", pageSize: "15px" })),
    ).toMatchObject({ page: 1, pageSize: ADMIN_USER_PAGE_SIZE });
    expect(
      parseAdminUserQuery(new URLSearchParams({ page: "1000000000000000000" })),
    ).toMatchObject({ page: ADMIN_USER_MAX_PAGE });
    expect(
      parseAdminUserQuery(new URLSearchParams({ page: "99999999999999999999" })),
    ).toMatchObject({ page: ADMIN_USER_MAX_PAGE });
  });

  it("accepts every known filter with a Thai label", () => {
    for (const filter of ADMIN_USER_FILTERS) {
      expect(ADMIN_USER_FILTER_LABELS[filter]).toBeTruthy();
      expect(parseAdminUserQuery(new URLSearchParams({ filter })).filter).toBe(filter);
    }
  });
});

describe("parseAdminUserPickerQuery", () => {
  it("defaults to ACTIVE status and limit 30", () => {
    expect(parseAdminUserPickerQuery(new URLSearchParams())).toEqual({
      q: "",
      status: "ACTIVE",
      limit: ADMIN_USER_PICKER_LIMIT,
    });
  });

  it("clamps limit and falls back unknown status to ACTIVE", () => {
    expect(
      parseAdminUserPickerQuery(new URLSearchParams({ q: "  สมชาย  ", status: "BAD", limit: "999" })),
    ).toEqual({
      q: "สมชาย",
      status: "ACTIVE",
      limit: 50,
    });
    expect(
      parseAdminUserPickerQuery(new URLSearchParams({ status: "ALL", limit: "10" })),
    ).toEqual({
      q: "",
      status: "ALL",
      limit: 10,
    });
  });
});

describe("shouldSearchAllRoles", () => {
  it("searches all roles when filter is STAFF and q is non-empty", () => {
    expect(shouldSearchAllRoles("STAFF", "สมชาย")).toBe(true);
  });

  it("keeps role filter when q is empty or filter is explicit", () => {
    expect(shouldSearchAllRoles("STAFF", "")).toBe(false);
    expect(shouldSearchAllRoles("RESCUER", "สมชาย")).toBe(false);
    expect(shouldSearchAllRoles("USER", "สมชาย")).toBe(false);
    expect(shouldSearchAllRoles("SUSPENDED", "สมชาย")).toBe(false);
  });
});

describe("escapeIlikePattern", () => {
  it("escapes %, _, and backslash", () => {
    expect(escapeIlikePattern("100%_test\\name")).toBe("100\\%\\_test\\\\name");
  });
});

describe("pageRange, clampPage, and formatUserRangeLabel", () => {
  it("computes inclusive Supabase range bounds", () => {
    expect(pageRange(1, 20)).toEqual({ from: 0, to: 19 });
    expect(pageRange(6, 20)).toEqual({ from: 100, to: 119 });
  });

  it("clamps out-of-range page back to last non-empty page", () => {
    expect(clampPage(5, 40, 20)).toBe(2);
    expect(clampPage(2, 0, 20)).toBe(1);
    expect(clampPage(0, 120, 20)).toBe(1);
    expect(clampPage(3, 41, 20)).toBe(3);
  });

  it("formats range label with en-dash for empty, partial, and full pages", () => {
    expect(formatUserRangeLabel(1, 20, 0, 0)).toBe("แสดง 0 จาก 0 คน");
    expect(formatUserRangeLabel(1, 20, 20, 120)).toBe("แสดง 1–20 จาก 120 คน");
    expect(formatUserRangeLabel(2, 20, 20, 120)).toBe("แสดง 21–40 จาก 120 คน");
    expect(formatUserRangeLabel(7, 20, 3, 123)).toBe("แสดง 121–123 จาก 123 คน");
  });
});

describe("canCommitPickerSelection", () => {
  it("blocks committing selection while loading or when query has not finished fetching", () => {
    expect(
      canCommitPickerSelection({
        loading: true,
        query: "สมชาย",
        fetchedQuery: "สมชาย",
        optionsCount: 1,
        activeIndex: 0,
      }),
    ).toBe(false);
    expect(
      canCommitPickerSelection({
        loading: false,
        query: "สมชาย",
        fetchedQuery: "",
        optionsCount: 30,
        activeIndex: 0,
      }),
    ).toBe(false);
    expect(
      canCommitPickerSelection({
        loading: false,
        query: "  สมชาย  ",
        fetchedQuery: null,
        optionsCount: 1,
        activeIndex: 0,
      }),
    ).toBe(false);
  });

  it("allows committing selection only when results match trimmed query and index is in bounds", () => {
    expect(
      canCommitPickerSelection({
        loading: false,
        query: "  สมชาย  ",
        fetchedQuery: "สมชาย",
        optionsCount: 2,
        activeIndex: 1,
      }),
    ).toBe(true);
    expect(
      canCommitPickerSelection({
        loading: false,
        query: "สมชาย",
        fetchedQuery: "สมชาย",
        optionsCount: 0,
        activeIndex: 0,
      }),
    ).toBe(false);
  });
});
