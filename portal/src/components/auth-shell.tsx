import Image from "next/image";

/** Layout for the signed-out pages: brand panel on the left, form on the right. */
export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-[480px] shrink-0 flex-col justify-between bg-sidebar p-12 text-sidebar-foreground lg:flex">
        <Image
          src="/logo-light.png"
          alt="Zero Plastic Movement"
          width={160}
          height={84}
          priority
        />
        <div className="space-y-3">
          <p className="text-display-md text-white">Lead your chapter.</p>
          <p className="text-body-lg text-white/80">
            Plan projects, review reports and look after your Volunteers, all in
            one place.
          </p>
        </div>
        <p className="text-body-sm text-white/60">
          Zero Plastic Movement portal
        </p>
      </aside>
      <main className="flex flex-1 flex-col">
        <div className="bg-sidebar px-6 py-5 lg:hidden">
          <Image
            src="/logo-light.png"
            alt="Zero Plastic Movement"
            width={110}
            height={58}
            priority
          />
        </div>
        <div className="flex flex-1 items-center justify-center px-6 py-12">
          <div className="w-full max-w-[420px] space-y-8">
            <div className="space-y-2">
              <h1 className="text-heading-lg text-contrast">{title}</h1>
              {subtitle ? (
                <p className="text-body-md text-muted-foreground">{subtitle}</p>
              ) : null}
            </div>
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
