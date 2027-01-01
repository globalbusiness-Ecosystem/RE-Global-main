'use client';
import type { NavLanguage } from '@/lib/nav-i18n';
import { hm } from '@/lib/home-labels';

import { useState, useEffect, Suspense, useMemo } from 'react';
import { useProperties } from '@/lib/useProperties';
import { usePiAuth } from '@/contexts/pi-auth-context';
import { useLanguage } from '@/contexts/language-context';
import { useFirebaseDatabase } from '@/lib/firebase-database';
import dynamic from 'next/dynamic';
import { toast } from 'sonner';
import Header from '@/components/header';
import BottomNav from '@/components/bottom-nav';
import { useStayAlertCount } from '@/hooks/use-stay-alert-count';
import HomePage from '@/components/pages/home-page';
import BuyPage from '@/components/pages/buy-page';
import RentPage from '@/components/pages/rent-page';
import FavoritesPage from '@/components/pages/favorites-page';
import DashboardPage from '@/components/pages/dashboard-page';
import AlertsPage from '@/components/pages/alerts-page';
import PaymentPage from '@/components/pages/payment-page';
import UnitDeepLink from '@/components/unit-deeplink';
import ProfilePage from '@/components/pages/profile-page';

// Lazy load category pages to reduce initial bundle size
const MapPage = dynamic(() => import('@/components/pages/map-page'), { 
  ssr: false, 
  loading: () => <div className="w-full h-full bg-background" /> 
});
const SettingsPage = dynamic(() => import('@/components/pages/settings-page'), { 
  ssr: false, 
  loading: () => <div className="w-full h-full bg-background" /> 
});
const HotelPage = dynamic(() => import('@/components/pages/hotel-page'), { 
  ssr: false, 
  loading: () => <div className="w-full h-full bg-background" /> 
});
const InvestPage = dynamic(() => import('@/components/pages/invest-page'), { 
  ssr: false, 
  loading: () => <div className="w-full h-full bg-background" /> 
});
const TokenizedPage = dynamic(() => import('@/components/pages/tokenized-page'), { 
  ssr: false, 
  loading: () => <div className="w-full h-full bg-background" /> 
});
const AbroadPage = dynamic(() => import('@/components/pages/abroad-page'), { 
  ssr: false, 
  loading: () => <div className="w-full h-full bg-background" /> 
});
const OffPlanPage = dynamic(() => import('@/components/pages/offplan-page'), { 
  ssr: false, 
  loading: () => <div className="w-full h-full bg-background" /> 
});
const PartnersPage = dynamic(() => import('@/components/pages/partners-page'), { 
  ssr: false, 
  loading: () => <div className="w-full h-full bg-background" /> 
});
const InstallmentPage = dynamic(() => import('@/components/pages/installment-page'), {
  ssr: false,
  loading: () => <div className="w-full h-full bg-background" />
});
const RETokenPage = dynamic(() => import('@/components/pages/re-token-page'), {
  ssr: false,
  loading: () => <div className="w-full h-full bg-background" />
});
const GuidePage = dynamic(() => import('@/components/pages/guide-page'), {
  loading: () => <div className="p-6 text-center text-muted-foreground">...</div>,
});
const AboutPage = dynamic(() => import('@/components/pages/about-page'), {
  ssr: false,
  loading: () => <div className="w-full h-full bg-background" />
});
const WhitePaperPage = dynamic(() => import('@/components/pages/whitepaper-page'), { 
  ssr: false, 
  loading: () => <div className="w-full h-full bg-background" /> 
});
const AnalyticsPage = dynamic(() => import('@/components/pages/analytics-page'), { 
  ssr: false, 
  loading: () => <div className="w-full h-full bg-background" /> 
});
const ContractsPage = dynamic(() => import('@/components/pages/contracts-page'), { 
  ssr: false, 
  loading: () => <div className="w-full h-full bg-background" /> 
});
const InspectionsPage = dynamic(() => import('@/components/pages/inspections-page'), { 
  ssr: false, 
  loading: () => <div className="w-full h-full bg-background" /> 
});
export default function App() {
  const { properties, loading: propertiesLoading } = useProperties();
  const { username } = usePiAuth();
  const { language, setLanguage } = useLanguage();
  const { getFavoritesForUser, addFavorite, removeFavorite } = useFirebaseDatabase();
  const [currentPage, setCurrentPage] = useState('home');
  const alertCount = useStayAlertCount(currentPage);
  const [, setPreviousPage] = useState('home');
  const [currency] = useState<'PI' | 'USD'>('PI');
  const [favorites, setFavorites] = useState<string[]>([]);
  const [logoTaps, setLogoTaps] = useState(0);
  const [showAdminPin, setShowAdminPin] = useState(false);

  // Load this user's own favorites from Firestore once we know who they are
  useEffect(() => {
    if (!username) return;
    getFavoritesForUser(username).then((favs) => {
      setFavorites(favs.map((f) => f.propertyId));
    });
  }, [username]);

  // Memoize featured properties
  const featuredProperties = useMemo(
    () => properties.filter(p => p.featured === true),
    [properties]
  );

  // Listen for custom navigation events from property cards
  useEffect(() => {
    const handleNavigation = (event: Event) => {
      try {
        const customEvent = event as CustomEvent;
        handlePageChange(customEvent.detail);
      } catch (error) {
        console.error('Navigation error:', error);
        toast.error('Something went wrong, please try again');
      }
    };
    
    window.addEventListener('navigateToPage', handleNavigation);
    return () => window.removeEventListener('navigateToPage', handleNavigation);
  }, []);

  const handlePageChange = (newPage: string) => {
    try {
      setPreviousPage(currentPage);
      setCurrentPage(newPage);
    } catch (error) {
      console.error('Page change error:', error);
      toast.error('Something went wrong, please try again');
    }
  };

  const goBack = () => {
    try {
      setCurrentPage('home');
    } catch (error) {
      console.error('Go back error:', error);
      toast.error('Something went wrong, please try again');
    }
  };

  const toggleFavorite = (propertyId: string) => {
    try {
      const isCurrentlyFavorite = favorites.includes(propertyId);
      setFavorites((prev) =>
        prev.includes(propertyId)
          ? prev.filter((id) => id !== propertyId)
          : [...prev, propertyId]
      );
      if (username) {
        if (isCurrentlyFavorite) {
          removeFavorite(username, propertyId);
        } else {
          const prop = properties.find((p) => p.id === propertyId);
          addFavorite(username, propertyId, prop?.price);
        }
      }
    } catch (error) {
      console.error('Toggle favorite error:', error);
      toast.error('Something went wrong, please try again');
    }
  };

  const handleLogoTap = () => {
    const newTaps = logoTaps + 1;
    setLogoTaps(newTaps);

    if (newTaps === 7) {
      setShowAdminPin(true);
      setLogoTaps(0);
    }
  };

  // Memoize category pages list to prevent unnecessary recalculations
  const categoryPages = useMemo(() => 
    ['hotel', 'invest', 'tokenized', 'abroad', 'offplan', 'installment', 'partners', 'whitepaper', 'about', 'guide', 'sell', 'help', 'analytics'],
    []
  );

  const showBackButton = categoryPages.includes(currentPage) || currentPage === 'whitepaper';

  // Memoize the rendered page to prevent unnecessary re-renders
  const renderedPage = useMemo(() => {
    switch (currentPage) {
      case 'home':
        return (
          <HomePage
            language={language}
            onCategoryClick={handlePageChange}
            properties={featuredProperties}
            propertiesLoading={propertiesLoading}
          />
        );
      case 'dashboard':
        return <DashboardPage language={language} onBack={() => handlePageChange('home')} favorites={favorites} />;
      case 'alerts':
        return <AlertsPage language={language} onBack={() => handlePageChange('home')} />;
      case 'map':
        return <MapPage language={language} onBack={() => handlePageChange('home')} />;
      case 'profile':
        return (
          <ProfilePage
            language={language}
            favorites={favorites}
            onBack={() => handlePageChange('home')}
          />
        );
      case 'payment':
        return (
          <PaymentPage
            language={language}
            userId="user_123"
            onBack={() => handlePageChange('dashboard')}
          />
        );
      case 'buy':
        return (
          <BuyPage
            language={language}
            currency={currency}
            favorites={favorites}
            toggleFavorite={toggleFavorite}
          />
        );
      case 'rent':
        return (
          <RentPage
            language={language}
            currency={currency}
            favorites={favorites}
            toggleFavorite={toggleFavorite}
          />
        );
      case 'favorites':
        return (
          <FavoritesPage
            language={language}
            currency={currency}
            favorites={favorites}
            toggleFavorite={toggleFavorite}
          />
        );
      case 'analytics':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <AnalyticsPage language={language} currency={currency} />
          </div>
        );
      case 'contracts':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <ContractsPage language={language} onBack={() => handlePageChange('home')} />
          </div>
        );
      case 'inspections':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <InspectionsPage language={language} onBack={() => handlePageChange('home')} onNavigate={handlePageChange} />
          </div>
        );
      case 'retoken':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <RETokenPage language={language} onBack={() => handlePageChange('home')} onNavigate={handlePageChange} />
          </div>
        );
      case 'settings':
        return (
          <SettingsPage
            language={language}
            setLanguage={setLanguage}
            onWhitePaperClick={() => handlePageChange('whitepaper')}
              onNavigate={handlePageChange}
            onBack={() => handlePageChange('home')}
          />
        );
      case 're-token':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <RETokenPage
              language={language}
              onBack={goBack}
            />
          </div>
        );
      case 'guide':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <GuidePage language={language} onBack={goBack} onNavigate={handlePageChange} showBackButton={true} />
          </div>
        );
      case 'about':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <AboutPage language={language} onBack={goBack} showBackButton={true} />
          </div>
        );
      case 'whitepaper':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <WhitePaperPage
              language={language}
              onBack={goBack}
              showBackButton={true}
            />
          </div>
        );
      case 'hotel':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <HotelPage
              language={language}
              currency={currency}
              favorites={favorites}
              toggleFavorite={toggleFavorite}
              onBack={goBack}
              showBackButton={showBackButton}
            />
          </div>
        );
      case 'invest':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <InvestPage
              language={language}
              currency={currency}
              favorites={favorites}
              toggleFavorite={toggleFavorite}
              onBack={goBack}
              showBackButton={showBackButton}
            />
          </div>
        );
      case 'tokenized':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <TokenizedPage
              language={language}
              currency={currency}
              favorites={favorites}
              toggleFavorite={toggleFavorite}
              onBack={goBack}
              showBackButton={showBackButton}
            />
          </div>
        );
      case 'abroad':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <AbroadPage
              language={language}
              currency={currency}
              favorites={favorites}
              toggleFavorite={toggleFavorite}
              onBack={goBack}
              showBackButton={showBackButton}
            />
          </div>
        );
      case 'offplan':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <OffPlanPage
              language={language}
              currency={currency}
              favorites={favorites}
              toggleFavorite={toggleFavorite}
              onBack={goBack}
              showBackButton={showBackButton}
            />
          </div>
        );
      case 'installment':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <InstallmentPage language={language} onBack={goBack} showBackButton={showBackButton} />
          </div>
        );
      case 'partners':
        return (
          <div className="animate-in slide-in-from-right duration-300">
            <PartnersPage language={language} onBack={goBack} showBackButton={showBackButton} />
          </div>
        );
      case 'sell':
        return (
          <div className="animate-in slide-in-from-right duration-300 px-4 py-6 space-y-6">
            <div className="flex items-center gap-3 mb-6">
              <button
                onClick={goBack}
                className="p-2 hover:bg-gray-800 rounded transition"
              >
                <span className="text-gray-400 text-lg">←</span>
              </button>
              <h1 className="text-3xl font-bold text-accent">
                {hm('sellTitle', language)}
              </h1>
            </div>
            <p className="text-gray-300">
              {hm('sellSub', language)}
            </p>
          </div>
        );
      case 'help':
        return (
          <div className="animate-in slide-in-from-right duration-300 px-4 py-6 space-y-6">
            <div className="flex items-center gap-3 mb-6">
              <button
                onClick={goBack}
                className="p-2 hover:bg-gray-800 rounded transition"
              >
                <span className="text-gray-400 text-lg">←</span>
              </button>
              <h1 className="text-3xl font-bold text-accent">
                {hm('helpTitle', language)}
              </h1>
            </div>
            <p className="text-gray-300">
              {hm('helpSub', language)}
            </p>
            <div className="bg-card border border-border rounded-lg overflow-hidden">
              <div className="divide-y divide-border">
                <a
                  href="mailto:globalbusiness435@gmail.com"
                  className="flex items-center gap-3 px-4 py-3.5 hover:bg-accent/5 transition group"
                >
                  <span className="text-accent text-lg shrink-0">✉️</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-muted-foreground">
                      {hm('email', language)}
                    </p>
                    <p className="text-sm font-medium text-foreground truncate">globalbusiness435@gmail.com</p>
                  </div>
                  <span className="text-muted-foreground shrink-0">›</span>
                </a>
                <a
                  href="https://wa.me/201010810558"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 px-4 py-3.5 hover:bg-accent/5 transition group"
                >
                  <span className="text-green-500 text-lg shrink-0">📱</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-muted-foreground">
                      {hm('whatsapp', language)}
                    </p>
                    <p className="text-sm font-medium text-foreground">+20 10 1081 0558</p>
                  </div>
                  <span className="text-muted-foreground shrink-0">›</span>
                </a>
              </div>
            </div>
          </div>
        );
      default:
        return (
          <HomePage
            language={language}
            onCategoryClick={handlePageChange}
            properties={featuredProperties}
            propertiesLoading={propertiesLoading}
          />
        );
    }
  }, [currentPage, language, currency, favorites, featuredProperties, propertiesLoading]);

  return (
    <div className="h-screen bg-background text-foreground flex flex-col overflow-hidden">
      <Header 
        language={language} 
        onSettingsClick={() => handlePageChange('settings')}
        onMenuItemClick={handlePageChange}
        currentPage={currentPage}
        onLogoTap={handleLogoTap}
      />
      <div className="flex-1 overflow-y-auto pb-20">
        <Suspense fallback={<div className="w-full h-full bg-background" />}>
          {renderedPage}
        </Suspense>
      </div>
      <BottomNav currentPage={currentPage} setCurrentPage={handlePageChange} language={language} alertCount={alertCount} />
      <UnitDeepLink properties={properties} language={language} />

      {/* Admin PIN Modal */}
      {showAdminPin && (
        <AdminPinModal
          language={language}
          onClose={() => setShowAdminPin(false)}
        />
      )}
    </div>
  );
}

interface AdminPinModalProps {
  language: NavLanguage;
  onClose: () => void;
}

function AdminPinModal({ language, onClose }: AdminPinModalProps) {
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [showSuccess, setShowSuccess] = useState(false);

  const handlePinSubmit = async () => {
    try {
      const res = await fetch('/api/admin-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: pinInput }),
      });
      if (res.ok) {
        setPinError('');
        setShowSuccess(true);
        setTimeout(() => {
          window.location.assign('/admin');
        }, 800);
        return;
      }
      if (res.status === 429) {
        setPinError(hm('pinTooMany', language));
      } else if (res.status === 500) {
        setPinError(hm('pinNotConfigured', language));
      } else {
        setPinError(hm('pinInvalid', language));
      }
    } catch {
      setPinError(hm('pinConnection', language));
    }
    setPinInput('');
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handlePinSubmit();
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4">
      <div className="bg-card border border-border rounded-xl p-6 max-w-sm w-full space-y-4 animate-in fade-in">
        <h2 className="text-2xl font-bold text-accent text-center">
          {hm('adminAccess', language)}
        </h2>

        {!showSuccess ? (
          <>
            <p className="text-muted-foreground text-sm text-center">
              {hm('enterPin', language)}
            </p>

            <input
              type="password"
              maxLength={6}
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value);
                setPinError('');
              }}
              onKeyPress={handleKeyPress}
              className="w-full bg-background border border-border rounded-lg px-4 py-3 text-center text-2xl tracking-widest text-foreground focus:outline-none focus:border-accent"
              placeholder="••••••" aria-label={hm('enterPin', language)}
              autoFocus
            />

            {pinError && (
              <p className="text-sm text-red-500 text-center">{pinError}</p>
            )}

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                onClick={onClose}
                className="border border-border text-foreground py-2 rounded-lg font-semibold hover:bg-background/50 transition"
              >
                {hm('cancel', language)}
              </button>
              <button
                onClick={handlePinSubmit}
                className="bg-accent hover:bg-accent/90 text-accent-foreground py-2 rounded-lg font-semibold transition"
              >
                {hm('submit', language)}
              </button>
            </div>
          </>
        ) : (
          <div className="text-center space-y-3 py-4">
            <p className="text-green-500 text-lg font-semibold">
              {hm('accessGranted', language)}
            </p>
            <p className="text-sm text-muted-foreground">
              {hm('welcomeAdmin', language)}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
