import type { Metadata } from "next";
import Link from "next/link";
import { PublicShell } from "@/components/public-shell";

export const metadata: Metadata = {
  title: "Terms of use · ZeroPlastic One",
  description: "The rules for using the ZeroPlastic One Volunteer app.",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-heading-sm text-contrast">{title}</h2>
      <div className="space-y-2 text-body-md text-foreground">{children}</div>
    </section>
  );
}

/** Public terms of use for the Volunteer app. The app links here from sign-in, the Feed and Profile. */
export default function TermsPage() {
  return (
    <PublicShell title="Terms of use for ZeroPlastic One">
      <p className="text-body-sm text-muted-foreground">Last updated 25 December 2026</p>
      <p className="text-body-md">
        ZeroPlastic One is the free app for Volunteers of the Zero Plastic Movement. By using it, you agree to these
        terms and to our{" "}
        <Link href="/privacy/" className="text-link hover:underline">
          Privacy policy
        </Link>
        .
      </p>

      <Section title="Your account">
        <ul className="list-disc space-y-1 pl-5">
          <li>Use your real name and a photo of yourself. Your certificate prints that name, or another name of
            yours that you choose for it.</li>
          <li>Keep one account, and don&apos;t let anyone else check in or earn points for you.</li>
          <li>You must be 13 or older to join.</li>
          <li>If you&apos;re under 18, use the app with a parent or guardian&apos;s permission.</li>
        </ul>
      </Section>

      <Section title="What you add">
        <p>
          Other Volunteers and club leaders can see things you add, such as your name, photo, bio and good deeds.
          Add only what you have the right to share. We don&apos;t accept, and will remove:
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Nudity or sexual content of any kind</li>
          <li>Hate, or attacks on people for who they are or what they believe</li>
          <li>Bullying, threats, violence, or anything that puts a child at risk</li>
          <li>Photos of other people used without their permission, or pretending to be someone else</li>
          <li>Anything illegal, false, or posted to sell or advertise</li>
        </ul>
      </Section>

      <Section title="How you treat people">
        <p>
          The Feed shows you Volunteers you&apos;ve met at projects. Use it to stay in touch with the movement, not to
          harass anyone, collect their details or share their photo elsewhere.
        </p>
        <p>There is no tolerance for abusive content or abusive people in this app.</p>
      </Section>

      <Section title="Reporting and blocking">
        <p>
          Open a Volunteer&apos;s profile in the Feed and tap Report this profile. You can block them at the same time.
          The national team reads every report. We can hide a profile, remove content, take back points, or suspend or
          close an account that breaks these terms.
        </p>
      </Section>

      <Section title="Projects, points and rewards">
        <p>
          Follow the instructions of the project&apos;s leaders and look after your own safety. Points, gems and levels
          have no cash value, and we can correct them if they were added by mistake. Rewards come from partners and can
          run out or change.
        </p>
      </Section>

      <Section title="Leaving and changes">
        <p>
          You can stop at any time and{" "}
          <Link href="/delete-account/" className="text-link hover:underline">
            delete your account
          </Link>
          . We&apos;ll update this page when the rules change.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          Email the Zero Plastic Movement at{" "}
          <a href="mailto:info@zeroplastic.lk" className="text-link hover:underline">
            info@zeroplastic.lk
          </a>
          , or use Tell the Founder in the app.
        </p>
      </Section>
    </PublicShell>
  );
}
