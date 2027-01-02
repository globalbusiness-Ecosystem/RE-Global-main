'use client';

import { useCallback, useEffect, useState } from 'react';
import EscrowConfigPanel from './escrow-config-panel';
import DeployedContractsPanel from './deployed-contracts-panel';
import ProjectContractsPanel from './project-contracts-panel';
import SharesDeployPanel from './shares-deploy-panel';
import SecurityLabPanel from './security-lab-panel';
import PropertyPathPanel from './property-path-panel';
import GoLivePanel from './go-live-panel';
import DealBindingPanel from './deal-binding-panel';
import PermissionsPanel from './permissions-panel';
import SplitPreviewPanel from './split-preview-panel';
import WalletGatePanel from './wallet-gate-panel';
import WalletReadyPanel from './wallet-ready-panel';
import WalletBalancesPanel from './wallet-balances-panel';
import DealReconcilePanel from './deal-reconcile-panel';
import TtlPanel from './ttl-panel';
import AuditSurfacePanel from './audit-surface-panel';
import EmergencyPanel from './emergency-panel';
import { ContractLabPage } from './lab-contract-pages';
import SubTabs from './sub-tabs';
import EscrowHeader from './escrow-header';
import { adminApi, UnauthorizedError } from './admin-ui';
import { useLabels } from './admin-lang';
import { LABC } from '@/lib/admin-panels-i18n';

type Entry = { contractId: string; kind: string; label?: string; status: string; network?: string; visibility?: string; arbiters?: string[]; threshold?: number; wasmHash?: string; note?: string };
type Key = keyof typeof LABC & string;

const KIND_ICON: Record<string, string> = { deal: '🤝', escrow: '🔏', shares: '🧩', registry: '📒' };

// The escrow section, built like Payments: a bar of tabs in groups. "Contracts" holds the setup and the list, "Active contracts" gets one
// tab per contract that is not retired (its own full page), and "Lab" holds what the security lab proved. Owner only: every route behind it is.
export default function EscrowTab({ onUnauthorized }: { onUnauthorized: () => void }) {
  const u = onUnauthorized;
  const { t } = useLabels(LABC);
  const [rows, setRows] = useState<Entry[] | null>(null);

  const load = useCallback(() => {
    adminApi<{ contracts: Entry[] }>('/api/admin/deployed-contracts')
      .then((d) => setRows(d.contracts))
      .catch((e) => { if (e instanceof UnauthorizedError) u(); else setRows((r) => r ?? []); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { load(); }, [load]);

  // The bar is drawn once the list is known, so the tab that was open last time can be restored.
  if (!rows) return <p className="text-sm text-muted-foreground" role="status">…</p>;

  const live = rows.filter((r) => r.status !== 'retired');
  return (
    <>
    <EscrowHeader rows={rows.map((r) => ({ ...r, label: r.label ?? '', note: r.note ?? '', visibility: r.visibility === 'public' ? 'public' : 'private', arbiters: r.arbiters ?? [], threshold: r.threshold ?? 0, wasmHash: r.wasmHash ?? '' })) as Parameters<typeof EscrowHeader>[0]['rows']} />
    <SubTabs
      storeKey="escrow"
      tabs={[
        { id: 'ready', icon: '🚦', label: 'جاهزية الضمان', group: 'path', render: () => <GoLivePanel onUnauthorized={u} /> },
        { id: 'path', icon: '🛤️', label: 'مسار العقار', group: 'path', render: () => <PropertyPathPanel onUnauthorized={u} /> },
        { id: 'split', icon: '🧮', label: 'معاينة التقسيم', group: 'path', render: () => <SplitPreviewPanel onUnauthorized={u} /> },
        { id: 'deals', icon: '🔗', label: 'ربط الصفقات', group: 'path', render: () => <DealBindingPanel onUnauthorized={u} /> },
        { id: 'recon', icon: '⚖️', label: 'تسوية الصفقات', group: 'path', render: () => <DealReconcilePanel onUnauthorized={u} /> },
        { id: 'gate', icon: '🚫', label: 'المحافظ المحظورة', group: 'path', render: () => <WalletGatePanel onUnauthorized={u} /> },
        { id: 'wallets', icon: '👛', label: 'جاهزية المحافظ', group: 'path', render: () => <WalletReadyPanel onUnauthorized={u} /> },
        { id: 'balances', icon: '💰', label: 'المحافظ وعملاتها', group: 'path', render: () => <WalletBalancesPanel onUnauthorized={u} /> },
        { id: 'overview', icon: '⚙️', label: 'الإعدادات والتوقيع', group: 'contracts', render: () => <EscrowConfigPanel onUnauthorized={u} /> },
        { id: 'registry', icon: '📋', label: 'العقود المفعّلة', group: 'contracts', render: () => <DeployedContractsPanel onUnauthorized={u} onChanged={load} /> },
        { id: 'projects-chain', icon: '🏗️', label: 'عقود المشاريع', group: 'contracts', render: () => <ProjectContractsPanel onUnauthorized={u} /> },
        { id: 'shares', icon: '🧩', label: 'نشر الحصص', group: 'contracts', render: () => <SharesDeployPanel onUnauthorized={u} /> },
        { id: 'ttl', icon: '⏳', label: 'صلاحية التخزين', group: 'contracts', render: () => <TtlPanel onUnauthorized={u} /> },
        { id: 'emergency', icon: '🛑', label: 'الإيقاف الطارئ', group: 'contracts', render: () => <EmergencyPanel onUnauthorized={u} /> },
        ...live.map((r) => ({
          id: `c-${r.contractId}`,
          icon: KIND_ICON[r.kind] ?? '📄',
          label: `${r.label || t(`kind_${r.kind}` as Key)} …${r.contractId.slice(-4)}`,
          group: 'live',
          render: () => <ContractLabPage key={r.contractId} contractId={r.contractId} onUnauthorized={u} />,
        })),
        { id: 'lab', icon: '🧪', label: 'المعمل', group: 'lab', render: () => <SecurityLabPanel onUnauthorized={u} /> },
        { id: 'perms', icon: '🛡️', label: 'الصلاحيات والمحكّمين', group: 'lab', render: () => <PermissionsPanel onUnauthorized={u} /> },
        { id: 'audit', icon: '🧾', label: 'خريطة المدقّق', group: 'lab', render: () => <AuditSurfacePanel /> },
      ]}
    />
    </>
  );
}
