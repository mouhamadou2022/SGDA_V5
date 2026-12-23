// components/layout/AppHeader.tsx
'use client';

import React, { useState } from 'react';
import { LogOut, User, Settings, Shield, Sun, Moon, Monitor, Plane, TowerControl } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { AuthUser } from '@/lib/auth';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/lib/store';
import { CommandPaletteTrigger } from './CommandPalette';
import { NotificationCenter } from './NotificationCenter';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { clavierActivation } from '@/lib/a11y';

interface AppHeaderProps {
  user: AuthUser;
  onLogout: () => void;
}

export function AppHeader({ user, onLogout }: AppHeaderProps) {
  const router = useRouter();
  const theme = useAppStore(s => s.theme);
  const setTheme = useAppStore(s => s.setTheme);
  const setActiveModule = useAppStore(s => s.setActiveModule);
  const aerodromes = useAppStore(s => s.aerodromes);
  const [themeOpen, setThemeOpen] = useState(false);
  const [departementOpen, setDepartementOpen] = useState(false);
  const activeDepartement = useAppStore(s => s.activeDepartement);
  const setActiveDepartement = useAppStore(s => s.setActiveDepartement);

  const aerodrome = React.useMemo(
    () => aerodromes.find(a => a.id === user?.aerodrome_id),
    [aerodromes, user?.aerodrome_id]
  );

  const getRoleLabel = (role: string): string => {
    const labels: Record<string, string> = {
      admin: 'ADMINISTRATEUR',
      inspector: 'INSPECTEUR',
      dg_anacim: 'DG ANACIM',
      dg_operator: 'DG EXPLOITANT',
      focal_operator: 'FOCAL EXPLOITANT',
      staff_operator: 'PERSONNEL EXPLOITANT',
      guest: 'INVITÉ'
    };
    return labels[role] || role;
  };

  const getRoleIcon = (role: string) => {
    const icons: Record<string, React.ReactNode> = {
      admin: <Shield className="w-3 h-3" />,
      inspector: <User className="w-3 h-3" />,
      dg_anacim: <Shield className="w-3 h-3" />,
    };
    return icons[role] || <User className="w-3 h-3" />;
  };

  const estExpertTemporaire = user.acces_temporaire?.type === 'expert_externe'

  const getInitials = (firstName: string, lastName: string): string => {
    return `${firstName?.charAt(0) || ''}${lastName?.charAt(0) || ''}`.toUpperCase();
  };

  const handleLogoClick = () => {
    router.push('/dashboard');
  };

  const handleAvatarClick = () => {
    router.push('/profile');
  };

  return (
    <header className="app-header" data-role={user.role}>
      {/* Marque — sobre : le produit avant le décor */}
      <div role="button" tabIndex={0} onKeyDown={clavierActivation} className="flex items-center gap-4 cursor-pointer" onClick={handleLogoClick}>
        <div className="logo flex items-center gap-2.5">
          <span className="brand-mark" aria-hidden="true">
            <img src="/logo-aerorisq-mark.svg" alt="" className="block h-full w-full object-cover" />
          </span>
          <div className="leading-none">
            <span className="logo-brand relative z-10 block">
              AERORISQ<span className="brand-ia">IA</span>
            </span>
            <span className="logo-wordmark">SGDA · ANACIM</span>
          </div>
        </div>
        <Badge variant="role" className="role flex items-center gap-1">
          {getRoleIcon(user.role)}
          {estExpertTemporaire ? 'EXPERT EXTERNE · TEMPORAIRE' : getRoleLabel(user.role)}
        </Badge>
      </div>

      <div className="user-menu">
        {/* Sélecteur de département (admin uniquement) */}
        {user.role === 'admin' && (
          <DropdownMenu open={departementOpen} onOpenChange={setDepartementOpen}>
            <DropdownMenuTrigger asChild>
              <button
                className="action-button"
                aria-label="Changer de département"
                title={`Département : ${activeDepartement}`}
              >
                {activeDepartement === 'DNSA' ? <Plane className="h-4 w-4" /> : <TowerControl className="h-4 w-4" />}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="dropdown-menu animate-scale" align="end">
              <DropdownMenuLabel className="text-small font-semibold text-brand">Département</DropdownMenuLabel>
              <DropdownMenuSeparator className="dropdown-divider" />
              <DropdownMenuItem
                className={`dropdown-item cursor-pointer ${activeDepartement === 'DNSA' ? 'text-brand' : ''}`}
                onClick={() => { setActiveDepartement('DNSA'); setDepartementOpen(false) }}
              >
                <Plane className="w-4 h-4 mr-2" />
                DNSA — Aérodromes
              </DropdownMenuItem>
              <DropdownMenuItem
                className={`dropdown-item cursor-pointer ${activeDepartement === 'DNA' ? 'text-brand' : ''}`}
                onClick={() => { setActiveDepartement('DNA'); setDepartementOpen(false) }}
              >
                <TowerControl className="w-4 h-4 mr-2" />
                DNA — Navigation
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        {/* Command Palette Trigger */}
        <CommandPaletteTrigger />
        {aerodrome && (
          <span className="header-context-chip hidden lg:inline-flex items-center gap-2">
            <span className="status-dot ok" />
            <span className="header-context-name">{aerodrome.nom}</span>
            <span className="header-context-code">{aerodrome.code_oaci}</span>
          </span>
        )}

        {/* Thème Dropdown */}
        <DropdownMenu open={themeOpen} onOpenChange={setThemeOpen}>
          <DropdownMenuTrigger asChild>
            <button
              className="action-button"
              aria-label="Changer le thème"
              title="Thème actuel"
            >
              <Monitor className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="dropdown-menu animate-scale" align="end">
            <DropdownMenuLabel className="text-small font-semibold text-brand">Thème</DropdownMenuLabel>
            <DropdownMenuSeparator className="dropdown-divider" />
            <DropdownMenuItem
              className={`dropdown-item cursor-pointer ${theme === 'light' ? 'text-brand' : ''}`}
              onClick={() => setTheme('light')}
            >
              <Sun className="w-4 h-4 mr-2" />
              Clair
            </DropdownMenuItem>
            <DropdownMenuItem
              className={`dropdown-item cursor-pointer ${theme === 'dark' ? 'text-brand' : ''}`}
              onClick={() => setTheme('dark')}
            >
              <Moon className="w-4 h-4 mr-2" />
              Sombre
            </DropdownMenuItem>
            <DropdownMenuItem
              className={`dropdown-item cursor-pointer ${theme === 'system' ? 'text-brand' : ''}`}
              onClick={() => setTheme('system')}
            >
              <Monitor className="w-4 h-4 mr-2" />
              Système
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Notifications */}
        <NotificationCenter />

        {/* Nom de l'utilisateur */}
        <span className="user-name hidden sm:inline">
          {user.prenom} {user.nom}
        </span>

        {/* Avatar cliquable */}
        <div role="button" tabIndex={0} onKeyDown={clavierActivation}
          className="user-avatar transition-all cursor-pointer"
          onClick={handleAvatarClick}
          title="Mon profil"
        >
          {getInitials(user.prenom, user.nom)}
        </div>

        {/* Menu déroulant */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="action-button" aria-label="Menu utilisateur">
              <Settings className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="dropdown-menu animate-scale" align="end">
            <DropdownMenuLabel className="text-small font-semibold text-brand">
              {user.prenom} {user.nom}
            </DropdownMenuLabel>
            <DropdownMenuLabel className="text-xs text-muted pb-2">
              {getRoleLabel(user.role)}
            </DropdownMenuLabel>
            <DropdownMenuSeparator className="dropdown-divider" />
            <DropdownMenuItem
              className="dropdown-item cursor-pointer"
              onClick={() => router.push('/profile')}
            >
              <User className="w-4 h-4 mr-2" />
              Mon profil
            </DropdownMenuItem>
            <DropdownMenuItem
              className="dropdown-item cursor-pointer"
              onClick={() => setActiveModule('parametres')}
            >
              <Settings className="w-4 h-4 mr-2" />
              Préférences d&apos;affichage
            </DropdownMenuItem>
            <DropdownMenuSeparator className="dropdown-divider" />
            <DropdownMenuItem
              className="dropdown-item danger cursor-pointer"
              onClick={onLogout}
            >
              <LogOut className="w-4 h-4 mr-2" />
              Déconnexion
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}