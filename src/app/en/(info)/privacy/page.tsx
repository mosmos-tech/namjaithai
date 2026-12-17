import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy policy — Namjaithai SOS" };

// TF-101E: ฉบับภาษาอังกฤษของ /privacy (เดิมฝั่งอังกฤษลิงก์ไปหน้าไทย) — ถ้าไม่ตรงกันให้ยึดฉบับภาษาไทย
export default function EnglishPrivacyPage() {
  return (
    <article className="text-text-primary mx-auto max-w-3xl space-y-6 px-6 py-10">
      <h1 className="font-heading text-3xl font-bold">Privacy policy</h1>
      <p data-testid="privacy-thai-prevails">
        This is a translation. If it differs from the{" "}
        <Link href="/privacy" className="text-primary-700 underline" lang="th">
          Thai version
        </Link>
        , the Thai version prevails.
      </p>
      <p>
        Namjaithai SOS uses the information you report to assess the incident, coordinate rescue
        teams and contact you back.
      </p>
      <section>
        <h2 className="font-heading text-xl font-bold">Information we collect</h2>
        <p>
          Location, landmark, name, phone number, LINE ID, incident details, photos and any health
          information you provide, together with your consent records.
        </p>
      </section>
      <section>
        <h2 className="font-heading text-xl font-bold">Who can see it</h2>
        <p>
          Contact details are limited to the signed-in reporter, the rescuer who accepted the case
          and administrators. Health answers are stored separately and only the rescuer, the unit
          lead of the unit handling the case and administrators can see them. Details or photos you
          attach may contain health information and may be seen by people allowed to view the case.
        </p>
      </section>
      <section data-testid="privacy-on-behalf">
        <h2 className="font-heading text-xl font-bold">When you report for someone else</h2>
        <p>
          If you request help on behalf of another person (for example a relative in a flooded
          area), we collect the person&apos;s name, your relationship to them, their phone number
          (if given) and the location you pinned or the subdistrict you chose, together with the
          situation and health answers you provide.
        </p>
        <p>
          We process this information without first obtaining the affected person&apos;s consent to
          prevent or suppress a danger to life, body or health, under the Personal Data Protection
          Act B.E. 2562 (2019), Section 24(2), and for health information, Section 26(1).
        </p>
        <p>
          The same people can see it and it is kept for the same period as any other case (the
          rescuer and unit lead handling the case, and administrators · deleted 90 days after the
          case is closed).
        </p>
        <p>
          The affected person or their representative can ask to access, correct or delete the
          information through the project channel below by giving the case code. They do not need to
          be the reporter, and should not post personal information publicly. We may ask for
          information to verify identity before acting on a request.
        </p>
        <p>
          If you report for someone else, give only the information needed for the rescue and let
          the affected person know when you can.
        </p>
      </section>
      {/* TF-111C: bystander reports — draft, needs legal review before production */}
      <section data-testid="privacy-bystander">
        <h2 className="font-heading text-xl font-bold">When you report as a witness</h2>
        <p>
          If you are at the scene but are not the affected person (for example, you drive past a
          house on fire), the GPS location or the pin you place is used as the incident location. We
          therefore keep your location at the time of the report, together with your name and phone
          number so the team can call you back.
        </p>
        <p>
          The affected person&apos;s name and phone number are optional. Give them only if you know
          them, together with the situation and health details you saw.
        </p>
        <p>
          We process the affected person&apos;s information without first obtaining their consent to
          prevent or suppress a danger to life, body or health, under the Personal Data Protection
          Act B.E. 2562 (2019), Section 24(2), and for health information, Section 26(1).
        </p>
        <p>
          The same people can see it and it is kept for the same period as any other case (the
          rescuer and unit lead handling the case, and administrators · deleted 90 days after the
          case is closed). Witnesses do not need to confirm that the case is closed; the team or the
          unit lead confirms it.
        </p>
      </section>
      <section>
        <h2 className="font-heading text-xl font-bold">How long we keep it</h2>
        <p>
          The project deletes personal information 90 days after a case is closed. Automatic
          deletion is still being developed.
        </p>
      </section>
      <section>
        <h2 className="font-heading text-xl font-bold">Your rights and how to contact us</h2>
        <p>
          You can ask to access, correct or delete your information, or withdraw consent, by
          contacting the maintainers through the{" "}
          <a
            className="text-primary-700 underline"
            href="https://github.com/mosmos-tech/namjaithai/issues"
          >
            project channel
          </a>
          . Please do not include personal information in public messages. We may ask for
          information to verify identity before acting on a request.
        </p>
      </section>
      <p>
        <Link href="/en/request" className="text-primary-700 underline">
          Back to request help
        </Link>
      </p>
    </article>
  );
}
