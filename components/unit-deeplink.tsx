'use client';

import { useEffect, useState } from 'react';
import type { NavLanguage } from '@/lib/nav-i18n';
import type { Property } from '@/lib/useProperties';
import { unitParam } from '@/lib/project-page';
import { FirebasePropertyModal } from '@/components/pages/buy-page';
import { FirebaseRentModal } from '@/components/pages/rent-page';
import { FirebaseHotelModal } from '@/components/pages/hotel-page';
import { FirebaseTokenizedModal } from '@/components/pages/tokenized-page';

// The window of the unit's own section: dates for a stay or a rental, a number of shares, or the plain purchase.
const WINDOWS: Partial<Record<string, typeof FirebasePropertyModal>> = { rent: FirebaseRentModal, hotel: FirebaseHotelModal, tokenized: FirebaseTokenizedModal };

// "/?unit=<id>" (from a project page) opens that unit's usual details window. A hidden unit is not in `properties`, so nothing opens.
export default function UnitDeepLink({ properties, language }: { properties: Property[]; language: NavLanguage }) {
  const [id, setId] = useState('');
  useEffect(() => setId(unitParam(window.location.search)), []);
  const unit = id ? properties.find((p) => p.id === id) : undefined;
  if (!unit) return null;
  const close = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('unit');
    window.history.replaceState(window.history.state, '', url);
    setId('');
  };
  const Window = WINDOWS[unit.type] ?? FirebasePropertyModal;
  return <Window prop={unit} language={language} onClose={close} />;
}
