"use client";

import { useState, useTransition } from "react";
import { formatRevealedContacts, type RevealedContactInput } from "@/lib/domain";
import { revealCaseContact } from "../actions";

export function CaseContact({
  caseId,
  reportedOnBehalf,
}: {
  caseId: string;
  reportedOnBehalf?: boolean;
}) {
  const [contacts, setContacts] = useState<RevealedContactInput[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  function reveal() {
    startTransition(async () => {
      const result = await revealCaseContact(caseId);
      if (result.contacts) {
        setContacts(result.contacts);
        setError(null);
      } else setError(result.error ?? "ไม่สามารถแสดงข้อมูลติดต่อได้");
    });
  }
  const formatted = contacts ? formatRevealedContacts(contacts, reportedOnBehalf) : null;
  return (
    <section className="flex flex-col gap-3 rounded-[14px] border p-4" aria-label="ข้อมูลติดต่อ">
      <h2 className="font-heading text-xl font-semibold">ข้อมูลติดต่อ</h2>
      {!formatted && (
        <button
          type="button"
          onClick={reveal}
          disabled={pending}
          className="bg-primary-600 min-h-12 w-fit rounded-full px-5 font-semibold text-white disabled:opacity-50"
        >
          {pending ? "กำลังโหลด…" : "แสดงเบอร์โทร"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {formatted && (
        <div className="flex flex-col gap-3 break-words" data-testid="revealed-contacts">
          {formatted.map((contact, index) => (
            <div
              key={`${contact.role}-${index}`}
              data-testid={`contact-item-${contact.role.toLowerCase()}`}
              className={
                formatted.length > 1
                  ? "flex flex-col gap-1.5 rounded-[12px] border p-3"
                  : "flex flex-col gap-2"
              }
            >
              {contact.heading && <p className="font-semibold">{contact.heading}</p>}
              {contact.name && <p>ชื่อผู้ติดต่อ: {contact.name}</p>}
              {contact.address && <p>ที่อยู่: {contact.address}</p>}
              {contact.noPhoneNotice && (
                <p className="font-semibold text-amber-800" data-testid="victim-no-phone">
                  {contact.noPhoneNotice}
                </p>
              )}
              {contact.phone && (
                <a
                  className="text-primary-600 inline-flex min-h-12 items-center underline"
                  href={`tel:${contact.phone.replace(/[^+\d]/g, "")}`}
                >
                  โทร {contact.phone}
                </a>
              )}
              {contact.lineId && (
                <a
                  className="text-primary-600 inline-flex min-h-12 items-center underline"
                  href={`https://line.me/R/ti/p/~${encodeURIComponent(contact.lineId.replace(/^@/, ""))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  ติดต่อ LINE: {contact.lineId}
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
