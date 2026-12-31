'use client';
import type { NavLanguage } from '@/lib/nav-i18n';

import { ProjectShowcase } from '@/components/partners/project-showcase';
import { pp } from '@/lib/partner-projects-i18n';
import { FirestoreListings } from '@/components/firestore-listings';

interface InstallmentPageProps {
  language: NavLanguage;
  onBack?: () => void;
  showBackButton?: boolean;
}

// Instalments: everything on the platform that can be bought in monthly payments. Partner projects show up here by themselves once approved with a plan.
export default function InstallmentPage({ language, onBack, showBackButton }: InstallmentPageProps) {
  return (
    <main className="px-4 py-6 max-w-md md:max-w-2xl lg:max-w-5xl mx-auto">
      <header className="mb-6 rounded-2xl border border-border bg-gradient-to-br from-accent/20 via-card to-card p-5">
        <div className="flex items-center gap-3">
          {showBackButton && (
            <button onClick={onBack} aria-label={pp('instBack', language)} className="p-2 hover:bg-muted rounded transition flex-shrink-0">
              <span className="text-muted-foreground text-lg rtl:rotate-180 inline-block">←</span>
            </button>
          )}
          <h1 className="text-3xl font-bold text-accent">{pp('instTitle', language)}</h1>
        </div>
        <p className="mt-2 text-foreground">{pp('instTagline', language)}</p>
      </header>
      <FirestoreListings listingType="installment" language={language} />
      <ProjectShowcase language={language} installmentsOnly />
    </main>
  );
}
