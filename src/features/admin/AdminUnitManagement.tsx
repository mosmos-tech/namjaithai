"use client";
import Link from "next/link";
import { useState } from "react";
import { UnitLocationPicker } from "@/features/units/components/UnitLocationPicker";
import { UnitPicker } from "@/features/units/components/UnitPicker";
import { UNIT_CAPABILITY_LABELS, UnitCapability } from "@/lib/domain/incidents";
import { AdminManageStatus } from "./AdminManageStatus";
import {
  adminButtonClass as buttonClass,
  adminCardClass as cardClass,
  adminInputClass as inputClass,
  useAdminManage,
} from "./useAdminManage";

/**
 * TF-100 หน้า /admin/units "สร้างและค้นหาหน่วยกู้ภัย" (แอดมินเท่านั้น)
 * ย้ายกล่องหน่วยเดิมมาจาก /admin โดยไม่เขียนใหม่: ค้นหาหน่วย · สร้างหน่วยและแต่งตั้งหัวหน้า ·
 * หัวหน้าและความสามารถหน่วย (รวมพิกัดหน่วย) — ใช้ API /api/admin/manage เดิม
 * ฟอร์มสร้างลิงก์สมัคร (UnitInvitePanel) วางต่อท้ายในหน้า page.tsx
 */
export function AdminUnitManagement() {
  const { data, setQuery, busy, message, error, send } = useAdminManage();
  const [userSearch, setUserSearch] = useState("");
  const [unitName, setUnitName] = useState("");
  const [provinceChoice, setProvince] = useState("");
  const [leader, setLeader] = useState("");
  const [unitChoice, setSelectedUnit] = useState("");
  const [capEdits, setCapEdits] = useState<Record<string, string[]>>({});
  if (!data) return <p role={error ? "alert" : "status"}>{error || "กำลังโหลดข้อมูล…"}</p>;
  // หน่วยที่เลือกหายไปจากรายการ (เช่น โหลดใหม่) → กลับไปหน่วยแรก เหมือนเดิมใน /admin
  const selectedUnit = data.units.some((unit) => unit.id === unitChoice)
    ? unitChoice
    : (data.units[0]?.id ?? "");
  const province = provinceChoice || data.provinces[0]?.name_th || "";
  const caps =
    capEdits[selectedUnit] ??
    data.capabilities
      .filter((item) => item.unit_id === selectedUnit)
      .map((item) => item.capability);
  const unitRow = data.units.find((unit) => unit.id === selectedUnit);
  const activeUsers = data.users.filter((user) => user.status === "ACTIVE");
  const unitOptions = data.units.map((unit) => ({
    id: unit.id,
    label: unit.name,
    province: unit.province,
    isDemo: unit.source === "DEMO",
  }));
  return (
    <div className="grid gap-6">
      <AdminManageStatus message={message} error={error} />
      <section aria-labelledby="unit-search-heading" className={cardClass}>
        <h2 id="unit-search-heading" className="font-heading text-xl font-bold">
          ค้นหาหน่วย
        </h2>
        <p className="text-text-secondary mt-1">
          พิมพ์ชื่อหน่วยหรือจังหวัด เลือกแล้วจัดการหัวหน้า ความสามารถ และพิกัดได้ด้านล่าง
        </p>
        {data.units.length === 0 ? (
          <p className="mt-3">ยังไม่มีหน่วย</p>
        ) : (
          <div className="mt-4 grid gap-3">
            <UnitPicker
              label="หน่วยที่ต้องการจัดการ"
              placeholder="แตะเพื่อค้นหาหน่วย"
              options={unitOptions}
              value={selectedUnit}
              onChange={setSelectedUnit}
            />
            {unitRow && (
              <div className="flex flex-wrap gap-2">
                <a
                  href="#unit-heading"
                  className="border-border-strong inline-flex min-h-12 items-center justify-center rounded-full border px-5 font-semibold"
                >
                  จัดการหน่วยนี้
                </a>
                <Link
                  prefetch={false}
                  href={`/units/${unitRow.id}`}
                  className="border-border-strong inline-flex min-h-12 items-center justify-center rounded-full border px-5 font-semibold"
                >
                  ดูหน้าหน่วย
                </Link>
              </div>
            )}
          </div>
        )}
      </section>
      <section aria-labelledby="create-unit" className={cardClass}>
        <h2 id="create-unit" className="font-heading text-xl font-bold">
          สร้างหน่วยและแต่งตั้งหัวหน้า
        </h2>
        {/* เดิมใช้ช่องค้นหาของ "ผู้ใช้และสิทธิ์" ใน /admin หารายชื่อหัวหน้า — หน้านี้จึงมีช่องค้นหาของตัวเอง */}
        <form
          className="mt-4 flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setQuery(userSearch.trim());
          }}
        >
          <label className="min-w-0 flex-1">
            <span className="sr-only">ค้นหาผู้ใช้ที่จะเป็นหัวหน้า</span>
            <input
              className={inputClass}
              placeholder="ค้นหาชื่อผู้ใช้ที่จะเป็นหัวหน้า"
              value={userSearch}
              onChange={(event) => setUserSearch(event.target.value)}
            />
          </label>
          <button className={buttonClass}>ค้นหาผู้ใช้</button>
        </form>
        <form
          className="mt-4 grid gap-4 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            void send(
              { action: "create_unit", name: unitName, province, leaderId: leader },
              "สร้างหน่วยและแต่งตั้งหัวหน้าแล้ว",
            ).then((ok) => {
              if (ok) setUnitName("");
            });
          }}
        >
          <label className="min-w-0">
            ชื่อหน่วย
            <input
              className={inputClass}
              required
              maxLength={150}
              value={unitName}
              onChange={(event) => setUnitName(event.target.value)}
            />
          </label>
          <label className="min-w-0">
            จังหวัด
            <select
              className={inputClass}
              required
              value={province}
              onChange={(event) => setProvince(event.target.value)}
            >
              {data.provinces.map((item) => (
                <option key={item.name_th}>{item.name_th}</option>
              ))}
            </select>
          </label>
          <label className="min-w-0">
            หัวหน้าหน่วย
            <select
              aria-label="หัวหน้าหน่วย"
              className={inputClass}
              required
              value={leader}
              onChange={(event) => setLeader(event.target.value)}
            >
              <option value="">เลือกผู้ใช้ที่ยังใช้งานอยู่</option>
              {activeUsers.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.display_name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-end">
            <button className={buttonClass} disabled={busy}>
              สร้างหน่วย
            </button>
          </div>
        </form>
      </section>
      <section aria-labelledby="unit-heading" className={`${cardClass} scroll-mt-4`}>
        <h2 id="unit-heading" className="font-heading text-xl font-bold">
          หัวหน้าและความสามารถหน่วย
        </h2>
        {data.units.length === 0 ? (
          <p className="mt-3">ยังไม่มีหน่วย</p>
        ) : (
          <div className="mt-4 grid gap-4">
            <label className="min-w-0">
              เลือกหน่วย
              <select
                aria-label="เลือกหน่วย"
                className={inputClass}
                value={selectedUnit}
                onChange={(event) => setSelectedUnit(event.target.value)}
              >
                {data.units.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.name} · {unit.province}
                  </option>
                ))}
              </select>
            </label>
            {/* TF-60: หน่วยที่นำเข้าจาก OpenStreetMap ต้องให้เครดิตตามสัญญา ODbL */}
            {data.units.some((unit) => unit.source === "OSM") && (
              <p className="text-text-secondary text-sm">
                ข้อมูลหน่วยบางส่วน ©{" "}
                <a
                  className="underline"
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  OpenStreetMap contributors
                </a>{" "}
                (ODbL)
              </p>
            )}
            <label className="min-w-0">
              แต่งตั้งหัวหน้า
              <select
                aria-label="แต่งตั้งหัวหน้า"
                className={inputClass}
                value={leader}
                onChange={(event) => setLeader(event.target.value)}
              >
                <option value="">เลือกผู้ใช้</option>
                {activeUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.display_name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={buttonClass}
              disabled={busy || !leader}
              onClick={() =>
                void send(
                  { action: "assign_leader", unitId: selectedUnit, userId: leader },
                  "แต่งตั้งหัวหน้าแล้ว",
                )
              }
            >
              แต่งตั้งหัวหน้า
            </button>
            <fieldset>
              <legend className="font-semibold">ความสามารถของหน่วย</legend>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {Object.values(UnitCapability).map((capability) => (
                  <label
                    className="flex min-h-12 items-center gap-3 rounded-lg bg-slate-50 px-3"
                    key={capability}
                  >
                    <input
                      type="checkbox"
                      checked={caps.includes(capability)}
                      onChange={(event) =>
                        setCapEdits((current) => ({
                          ...current,
                          [selectedUnit]: event.target.checked
                            ? [...caps, capability]
                            : caps.filter((item) => item !== capability),
                        }))
                      }
                    />
                    {UNIT_CAPABILITY_LABELS[capability]}
                  </label>
                ))}
              </div>
            </fieldset>
            <button
              type="button"
              className={buttonClass}
              disabled={busy}
              onClick={() =>
                void send(
                  { action: "capabilities", unitId: selectedUnit, capabilities: caps },
                  "บันทึกความสามารถแล้ว",
                )
              }
            >
              บันทึกความสามารถ
            </button>
            {unitRow && (
              <UnitLocationPicker
                key={selectedUnit}
                unitId={selectedUnit}
                unitName={unitRow.name}
                province={unitRow.province}
                lat={unitRow.location_lat}
                lng={unitRow.location_lng}
                onSave={(point) =>
                  send(
                    {
                      action: "unit_location",
                      unitId: selectedUnit,
                      lat: point?.lat ?? null,
                      lng: point?.lng ?? null,
                    },
                    point ? "บันทึกพิกัดหน่วยแล้ว" : "ล้างพิกัดหน่วยแล้ว",
                  )
                }
              />
            )}
          </div>
        )}
      </section>
    </div>
  );
}
