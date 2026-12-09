import { describe, expect, it } from "vitest";
import { toInviteUnit } from "../unit-invites";

describe("TF-92 toInviteUnit", () => {
  it("สร้างชื่อเต็มพร้อมจังหวัดและคงชื่อเดิมไว้ให้ UnitPicker", () => {
    expect(
      toInviteUnit({
        id: "u-1",
        name: "ศูนย์ปฏิบัติการกู้ภัยทางน้ำและบรรเทาสาธารณภัยพิเศษ",
        branch_name: "ศูนย์ปฏิบัติการกู้ภัยทางน้ำและบรรเทาสาธารณภัยพิเศษ",
        district: "คลองเตย",
        province: "กรุงเทพมหานคร",
        source: "ADMIN",
        organizations: { name: "มูลนิธิร่วมใจอาสาสมัครกู้ภัยแห่งประเทศไทย" },
      }),
    ).toEqual({
      id: "u-1",
      name: "ศูนย์ปฏิบัติการกู้ภัยทางน้ำและบรรเทาสาธารณภัยพิเศษ",
      label:
        "มูลนิธิร่วมใจอาสาสมัครกู้ภัยแห่งประเทศไทย · ศูนย์ปฏิบัติการกู้ภัยทางน้ำและบรรเทาสาธารณภัยพิเศษ (คลองเตย กรุงเทพมหานคร)",
      province: "กรุงเทพมหานคร",
      isDemo: false,
    });
  });

  it("หน่วยไม่มีองค์กรและหน่วย DEMO แปลงป้ายได้ถูกต้อง", () => {
    expect(
      toInviteUnit({
        id: "u-2",
        name: "ศูนย์สมมติ สายนที",
        branch_name: null,
        district: null,
        province: "เชียงใหม่",
        source: "DEMO",
        organizations: null,
      }),
    ).toEqual({
      id: "u-2",
      name: "ศูนย์สมมติ สายนที",
      label: "ศูนย์สมมติ สายนที (เชียงใหม่)",
      province: "เชียงใหม่",
      isDemo: true,
    });
  });
});
