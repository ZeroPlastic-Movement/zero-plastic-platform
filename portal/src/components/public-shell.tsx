import Image from "next/image";

/** Layout for public pages about the Volunteer app (no login): brand bar and a readable column. */
export function PublicShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="bg-sidebar px-6 py-5">
        <Image src="/logo-light.png" alt="Zero Plastic Movement" width={110} height={58} priority />
      </header>
      <main className="flex flex-1 justify-center px-6 py-10">
        <div className="w-full max-w-[640px] space-y-6">
          <h1 className="text-heading-lg text-contrast">{title}</h1>
          {children}
        </div>
      </main>
      <footer className="px-6 py-6 text-center text-body-sm text-muted-foreground">
        ZeroPlastic One, the Zero Plastic Movement Volunteer app
      </footer>
    </div>
  );
}
