'use client';
import { Check } from 'lucide-react';
import { pt, type PartnerTextKey } from '@/lib/partners-i18n';
import { partnerStep, type PartnerStatusLike } from '@/lib/partner-path';

const STEPS = [1, 2, 3, 4] as const;

// The four steps from applying to earning, with the person's own place marked, and a note for the way they came in (Pi or web).
export function PartnerPath({ language, signedIn, status, invited, inPi }: { language: string; signedIn: boolean; status: PartnerStatusLike; invited?: number; inPi: boolean }) {
  const { current, blocked } = partnerStep({ signedIn, status, invited });
  return (
    <section aria-label={pt('pathTitle', language)} className="space-y-3">
      <h2 className="text-lg font-semibold text-foreground">{pt('pathTitle', language)}</h2>
      <ol className="grid gap-3 sm:grid-cols-4">
        {STEPS.map((n) => {
          const done = current > n;
          const here = current === n || (current === 0 && n === 1);
          return (
            <li key={n} aria-current={here ? 'step' : undefined} className={`rounded-lg border bg-card p-4 ${here ? (blocked ? 'border-amber-500' : 'border-accent ring-1 ring-accent') : 'border-border'}`}>
              <p className="flex items-center gap-2 font-semibold text-foreground">
                <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs ${done ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground'}`}>
                  {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : n}
                </span>
                {pt(`pStep${n}` as PartnerTextKey, language)}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">{pt(`pStep${n}d` as PartnerTextKey, language)}</p>
              {here && current > 0 && <p className="mt-2 text-xs font-medium text-accent">{pt('pathHere', language)}</p>}
            </li>
          );
        })}
      </ol>
      <p className="rounded-lg border border-border bg-muted/50 p-3 text-sm text-muted-foreground">{pt(inPi ? 'pathNotePi' : 'pathNoteWeb', language)}</p>
    </section>
  );
}
