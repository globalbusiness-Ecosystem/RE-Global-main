'use client';
import { formatNumber } from '@/lib/format';
import { a11yLabels } from '@/lib/a11y-labels';
import type { NavLanguage } from '@/lib/nav-i18n';

import { useEffect, useState } from 'react';
import { ArrowLeft, ScrollText, Copy, Check, ShieldCheck, Search, X, SlidersHorizontal, QrCode, Link2, Loader2, ShieldAlert } from 'lucide-react';
import { QRScannerModal } from '@/components/qr-scanner-modal';
import { ContractDetailView } from '@/components/contract-detail-view';
import { OnchainChip } from '@/components/onchain-chip';
import { useOnchainInfo } from '@/components/use-onchain-info';
import { verifyTransactionOnStellar, type StellarVerificationResult } from '@/lib/stellar-verify';
import { useFirebaseDatabase, type SmartContract } from '@/lib/firebase-database';
import { usePiAuth } from '@/contexts/pi-auth-context';
import { CONTRACTS_I18N } from '@/lib/contracts-i18n';
import { ex } from '@/lib/explorer-labels';
import { MyProperties } from '@/components/my-properties';
import { contractKind, CONTRACT_KINDS, KIND_ICON, KIND_STYLE, KIND_LABELS, type ContractKind } from '@/lib/contract-kind';
import { TAB_LABELS, NO_ASSETS, visibleTabs, safeTab, type ContractsTab, type AssetCounts } from '@/lib/contracts-tabs';

interface ContractsPageProps {
  language: NavLanguage;
  onBack?: () => void;
}

const statusStyles: Record<SmartContract['status'], string> = {
  pending: 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30',
  active: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
  completed: 'bg-green-500/15 text-green-400 border-green-500/30',
  cancelled: 'bg-red-500/15 text-red-400 border-red-500/30',
};

function VerifyOnChain({ txid, language }: { txid: string; language: NavLanguage }) {
  const t = CONTRACTS_I18N[language];
  const [status, setStatus] = useState<'idle' | 'loading' | 'done'>('idle');
  const [result, setResult] = useState<StellarVerificationResult | null>(null);

  const handleVerify = async () => {
    setStatus('loading');
    const res = await verifyTransactionOnStellar(txid);
    setResult(res);
    setStatus('done');
  };

  if (status === 'idle') {
    return (
      <button
        onClick={handleVerify}
        className="flex items-center gap-1.5 text-[11px] text-accent underline"
      >
        <Link2 className="w-3 h-3" />
        {t.verifyOnStellar}
      </button>
    );
  }

  if (status === 'loading') {
    return (
      <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Loader2 className="w-3 h-3 animate-spin" />
        {t.verifying}
      </span>
    );
  }

  if (result?.found && result.successful) {
    return (
      <span className="flex items-center gap-1.5 text-[11px] text-green-400">
        <ShieldCheck className="w-3 h-3" />
        {t.confirmedOnChainLedger(result.ledger ?? '')}
      </span>
    );
  }

  return (
    <span className="flex items-center gap-1.5 text-[11px] text-red-400">
      <ShieldAlert className="w-3 h-3" />
      {result?.error || t.notVerified}
    </span>
  );
}

function CopyId({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        } catch {}
      }}
      className="shrink-0 p-1 rounded hover:bg-white/10"
    >
      {copied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5 text-muted-foreground" />}
    </button>
  );
}

export default function ContractsPage({ language, onBack }: ContractsPageProps) {
  const t = CONTRACTS_I18N[language];
  const { username } = usePiAuth();
  const { getContractsForUser } = useFirebaseDatabase();

  const [contracts, setContracts] = useState<SmartContract[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SmartContract['status']>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | ContractKind>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [selectedContract, setSelectedContract] = useState<SmartContract | null>(null);
  const chainInfo = useOnchainInfo();
  const [tab, setTab] = useState<ContractsTab>('contracts');
  const [counts, setCounts] = useState<AssetCounts>(NO_ASSETS);
  const activeTab = safeTab(tab, counts);
  const tabNames = TAB_LABELS[language] ?? TAB_LABELS.en;
  const kindNames = KIND_LABELS[language] ?? KIND_LABELS.en;

  const load = async () => {
    setLoading(true);
    try {
      setContracts(username ? await getContractsForUser(username) : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username]);

  const filteredContracts = contracts.filter((c) => {
    if (statusFilter !== 'all' && c.status !== statusFilter) return false;
    if (typeFilter !== 'all' && contractKind(c) !== typeFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const haystack = [
        c.propertyTitle,
        c.id,
        c.buyerUsername,
        c.sellerUsername,
        c.contractIdOnChain,
        c.paymentId,
        c.txid,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const activeFilterCount = (statusFilter !== 'all' ? 1 : 0) + (typeFilter !== 'all' ? 1 : 0);

  return (
    <main className="min-h-screen bg-background text-foreground pb-20">
      <div className="max-w-2xl mx-auto px-4 py-6 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            {onBack && (
              <button aria-label={a11yLabels(language).back} onClick={onBack} className="p-1.5 rounded-md hover:bg-white/10">
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <div>
              <h1 className="text-xl font-bold text-accent flex items-center gap-2">
                <ScrollText className="w-5 h-5" />
                {t.smartContracts}
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t.yourContractsOnly}
              </p>
            </div>
          </div>
        </div>

        {visibleTabs(counts).length > 1 && (
          <div role="tablist" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {visibleTabs(counts).map((id) => {
              const on = id === activeTab;
              const n = id === 'contracts' ? 0 : counts[id];
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setTab(id)}
                  className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${
                    on ? 'border-accent bg-accent text-accent-foreground' : 'border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {tabNames[id]}{n > 0 ? ` (${n})` : ''}
                </button>
              );
            })}
          </div>
        )}

        <MyProperties language={language} section={activeTab === 'contracts' ? null : activeTab} onCounts={setCounts} />

        {activeTab === 'contracts' && (
        <>
        {/* Search + Filters */}
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.searchPlaceholder} aria-label={t.searchPlaceholder}
                className="w-full bg-card border border-border rounded-lg py-2.5 pl-9 pr-9 text-sm outline-none focus:border-accent"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-white/10"
                >
                  <X className="w-3.5 h-3.5 text-muted-foreground" />
                </button>
              )}
            </div>
            <button
              onClick={() => setShowScanner(true)}
              className="shrink-0 p-2.5 rounded-lg border border-border text-muted-foreground hover:text-accent hover:border-accent transition"
              title={t.scanQr}
            >
              <QrCode className="w-4 h-4" />
            </button>
            <button
              onClick={() => setShowFilters((v) => !v)}
              className={`relative shrink-0 p-2.5 rounded-lg border transition ${
                showFilters || activeFilterCount > 0
                  ? 'bg-accent/20 border-accent text-accent'
                  : 'border-border text-muted-foreground'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              {activeFilterCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-accent text-[10px] text-accent-foreground flex items-center justify-center">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>

          {showFilters && (
            <div className="bg-card border border-border rounded-lg p-3 space-y-3">
              <div>
                <p className="text-xs text-muted-foreground mb-1.5">{t.status}</p>
                <div className="flex flex-wrap gap-1.5">
                  {(['all', 'pending', 'active', 'completed', 'cancelled'] as const).map((s) => (
                    <button
                      key={s}
                      onClick={() => setStatusFilter(s)}
                      className={`text-xs px-2.5 py-1 rounded-full border ${
                        statusFilter === s
                          ? 'bg-accent text-accent-foreground border-accent'
                          : 'border-border text-muted-foreground'
                      }`}
                    >
                      {s === 'all' ? t.all : t.statusLabels[s]}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-1.5">{t.type}</p>
                <div className="flex flex-wrap gap-1.5">
                  {(['all', ...CONTRACT_KINDS] as const).map((ty) => (
                    <button
                      key={ty}
                      onClick={() => setTypeFilter(ty)}
                      className={`text-xs px-2.5 py-1 rounded-full border ${
                        typeFilter === ty
                          ? 'bg-accent text-accent-foreground border-accent'
                          : 'border-border text-muted-foreground'
                      }`}
                    >
                      {ty === 'all' ? t.all : `${KIND_ICON[ty]} ${kindNames[ty]}`}
                    </button>
                  ))}
                </div>
              </div>
              {activeFilterCount > 0 && (
                <button
                  onClick={() => {
                    setStatusFilter('all');
                    setTypeFilter('all');
                  }}
                  className="text-xs text-accent underline"
                >
                  {t.clearFilters}
                </button>
              )}
            </div>
          )}

          {(searchQuery || activeFilterCount > 0) && !loading && (
            <p className="text-xs text-muted-foreground">
              {t.resultsOf(filteredContracts.length, contracts.length)}
            </p>
          )}
        </div>

        {loading ? (
          <p className="text-sm text-muted-foreground text-center py-10">
            {t.loading}
          </p>
        ) : filteredContracts.length === 0 ? (
          <div className="text-center py-16 space-y-2">
            <ScrollText className="w-10 h-10 mx-auto text-muted-foreground/50" />
            <p className="text-sm text-muted-foreground">
              {contracts.length === 0 ? t.noContractsYet : t.noMatchingResults}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredContracts.map((c) => (
              <div key={c.id} className="bg-card border border-border rounded-lg p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{c.propertyTitle}</p>
                    <p className="text-xs text-muted-foreground mt-1 flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${KIND_STYLE[contractKind(c)]}`}>
                        <span aria-hidden="true">{KIND_ICON[contractKind(c)]}</span>{kindNames[contractKind(c)]}
                      </span>
                      <span>{formatNumber(c.amount, language)} {c.currency}</span>
                    </p>
                  </div>
                  <span className={`shrink-0 text-xs px-2 py-1 rounded-full border ${statusStyles[c.status]}`}>
                    {t.statusLabels[c.status]}
                  </span>
                </div>

                {c.contractIdOnChain && (
                  <div className="flex items-center gap-1.5 bg-background/60 rounded px-2 py-1">
                    <code className="text-[11px] text-muted-foreground break-all flex-1">
                      {c.contractIdOnChain}
                    </code>
                    <CopyId value={c.contractIdOnChain} />
                  </div>
                )}

                {c.txid && (
                  <div>
                    <VerifyOnChain txid={c.txid} language={language} />
                    <a href={`/explorer?q=${c.txid}`} className="mt-1 flex items-center gap-1.5 text-[11px] text-accent underline">
                      <Link2 className="w-3 h-3" />
                      {ex('openExplorer', language)}
                    </a>
                  </div>
                )}

                {chainInfo && <OnchainChip info={chainInfo} contractId={c.onchain?.contractId} dealId={c.onchain?.dealId} language={language} />}

                <div className="flex items-center justify-between">
                  <p className="text-[11px] text-muted-foreground/70">
                    {c.createdAt.toLocaleDateString(t.dateLocale, {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })}
                  </p>
                  <button
                    onClick={() => setSelectedContract(c)}
                    className="text-[11px] text-accent underline"
                  >
                    {t.viewFullContract}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        </>
        )}
      </div>

      {showScanner && (
        <QRScannerModal
          language={language}
          onClose={() => setShowScanner(false)}
          onScan={(value) => {
            setShowScanner(false);
            const match = value.match(/\/verify\/([^/?#]+)/);
            if (match) {
              const contractId = match[1];
              const found = contracts.find((c) => c.id === contractId);
              if (found) {
                setSelectedContract(found);
              } else {
                window.location.href = `/verify/${contractId}`;
              }
              return;
            }
            setTab('contracts');
            setSearchQuery(value);
          }}
        />
      )}

      {selectedContract && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-start justify-center overflow-y-auto p-4">
          <div className="mt-6 mb-6">
            <ContractDetailView contract={selectedContract} language={language} onClose={() => setSelectedContract(null)} />
          </div>
        </div>
      )}
    </main>
  );
}
