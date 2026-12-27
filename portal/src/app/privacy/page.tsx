import type { Metadata } from "next";
import Link from "next/link";
import { PublicShell } from "@/components/public-shell";

export const metadata: Metadata = {
  title: "Privacy policy · ZeroPlastic One",
  description: "How the ZeroPlastic One Volunteer app collects, uses and protects your data.",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-heading-sm text-contrast">{title}</h2>
      <div className="space-y-2 text-body-md text-foreground">{children}</div>
    </section>
  );
}

/** Public privacy policy for the Volunteer app (store listings link here). Keep in step with the app. */
export default function PrivacyPage() {
  return (
    <PublicShell title="Privacy policy for ZeroPlastic One">
      <p className="text-body-sm text-muted-foreground">Last updated 25 December 2026 (the Feed added)</p>
      <p className="text-body-md">
        ZeroPlastic One is the app for Volunteers of the Zero Plastic Movement. This page explains what the app
        collects, why, who can see it, and how to delete it. It covers the ZeroPlastic One app on iPhone and
        Android and this portal.
      </p>

      <Section title="What we collect">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Account details:</strong> your name and email, and the sign-in you use (Google, Apple or an
            emailed code). Your phone number if you add it.
          </li>
          <li>
            <strong>Profile:</strong> birthday, photo, short bio, the kind of Volunteer you are (student, professional
            and so on), company name, skills, interests and your club. If you verify you&apos;re a student, your
            university email or student ID.
          </li>
          <li>
            <strong>Volunteering:</strong> projects you RSVP to, check-ins and check-outs, hours and points, gems,
            certificates, recommendation letters, and the photos and notes you add to good deeds.
          </li>
          <li>
            <strong>Old app records:</strong> if you used the previous ZeroPlastic app, your name, email, mobile
            number, university or organisation, projects and marks from it, so your history can be added to your
            account.
          </li>
          <li>
            <strong>Feed:</strong> the thanks you send, whether you show in the Feed, and anyone you report or block. Names you search for are used to show the results and aren&apos;t kept.
          </li>
          <li>
            <strong>Location:</strong> your location (precise, or approximate if that&apos;s all you allow) only
            when you check in or out of a project, to confirm you&apos;re at the project site, and when you choose to
            add your location to a good deed. While a project&apos;s check-in is open, the app reads your location on
            your phone to show how far you are from the site, but sends it only when you check in or out. The app
            never uses location in the background.
          </li>
          <li>
            <strong>Messages:</strong> what you send with Tell the Founder, including any photos.
          </li>
          <li>
            <strong>Device:</strong> a push notification token so we can send you alerts you&apos;ve allowed.
          </li>
        </ul>
        <p>
          Photos come only from pictures you choose or take with the camera. The app has no ads, no advertising ID, and no third-party
          analytics or tracking.
        </p>
      </Section>

      <Section title="How we use it">
        <p>
          To run your account and the movement: show projects near you, record attendance, points and gems, issue
          certificates and letters, let your club leaders manage their projects, send you the alerts you&apos;ve
          turned on, and keep the community safe. We don&apos;t sell your data or use it for advertising.
        </p>
      </Section>

      <Section title="Who can see it">
        <ul className="list-disc space-y-1 pl-5">
          <li>Your club leaders and the movement&apos;s district and national teams, for running projects.</li>
          <li>
            Other Volunteers see your name, photo and points where the app shows them, such as leaderboards. Your
            public profile link shows only what&apos;s on it, and only if you share it.
          </li>
          <li>
            The Feed, in app version 2.1 and later, shows you to Volunteers you&apos;ve met: people who checked in to the same in-person project, as
            soon as both have checked in, or served on the same project committee. They see your photo, name, level, marks and the projects you took part in,
            how many people they know are going to a project (never who), and when you reach a new level. Your phone
            number, email and birthday are never shown in the Feed. You can switch it off at any time in the app,
            under Profile, Feed settings. Your club&apos;s coordinators can also hide a profile.
          </li>
          <li>
            If you report a profile, only the national team&apos;s administrators read the report. The person you
            report or block isn&apos;t told.
          </li>
          <li>
            Service providers that host the app for us (cloud servers, file storage, email, and Google and Apple for
            sign-in and push alerts). They process data only to provide that service.
          </li>
        </ul>
      </Section>

      <Section title="How we protect it">
        <p>
          All data travels over encrypted connections (HTTPS). Data is stored with our cloud providers with access
          limited to the people who need it, and leader actions in the portal are logged.
        </p>
      </Section>

      <Section title="Deleting your account">
        <p>
          In the app, open Profile and tap Delete my account. Or use{" "}
          <Link href="/delete-account/" className="text-link hover:underline">
            this page
          </Link>{" "}
          with your account email. We delete your name, contact details, photo, profile, sign-ins, alerts and
          upcoming RSVPs straight away. Past attendance, points and gems are kept without your name so club and
          project totals stay right.
        </p>
      </Section>

      <Section title="Children">
        <p>
          The app is for people aged 13 and over. Volunteers under 18 should use the app with a parent or guardian&apos;s permission, and club leaders
          supervise projects. Volunteers under 18 are hidden in the Feed until they switch it on themselves, which
          they should do only with a parent or guardian&apos;s permission.
        </p>
      </Section>

      <Section title="Changes and contact">
        <p>
          We&apos;ll update this page when the app changes what it collects. For questions about your data
          or this policy, email the Zero Plastic Movement at{" "}
          <a href="mailto:info@zeroplastic.lk" className="text-link hover:underline">
            info@zeroplastic.lk
          </a>
          , or use Tell the Founder in the app.
        </p>
        <p>
          The rules for using the app are in the{" "}
          <Link href="/terms/" className="text-link hover:underline">
            Terms of use
          </Link>
          .
        </p>
      </Section>
    </PublicShell>
  );
}
