// components/layout/AppNav.tsx
'use client';


import { AerorisqMark } from '@/components/ui/AerorisqMark'
import React, { useState, useEffect, useMemo } from 'react';
import { LayoutDashboard, Plane, ShieldCheck, Scale, CalendarDays, Eye, BookOpen, FolderOpen, GraduationCap, Briefcase, AlertTriangle, MessageSquare, Activity, Users, FileSearch, Key, AlertCircle, Archive, FileText, MessageCircle, ListTodo, Flame, Mail, ChevronLeft, ChevronRight, Target, Settings, Globe } from 'lucide-react'
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/lib/store'
import { estMessageLuPar, estMessageSupprimePour } from '@/lib/messagerieLecture';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { getModulesExclus } from '@/lib/config/departements';
import { useModulesDesactives } from '@/lib/modulesSettings';

interface AppNavProps {
  userRole: string;
  activeModule: string;
  onModuleChange: (module: string) => void;
  collapsed?: boolean;
}

/** Ordre d'affichage des sections du rail. */
const GROUP_ORDER = [
  'Pilotage',
  'Surveillance',
  'Référentiels',
  'Ressources',
  'Analyse',
  'Échanges',
  'Administration',
  'Portail exploitant',
] as const

export function AppNav({ userRole, activeModule, onModuleChange, collapsed = false }: AppNavProps) {
  const ecarts = useAppStore(s => s.ecarts);
  const messages = useAppStore(s => s.messages);
  const activeDepartement = useAppStore(s => s.activeDepartement);
  const certifications = useAppStore(s => s.certifications);
  const homologations = useAppStore(s => s.homologations);
  const aerodromes = useAppStore(s => s.aerodromes);
  const user = useAppStore(s => s.user);
  const estExpertTemporaire = user?.acces_temporaire?.type === 'expert_externe';
  const modulesDesactives = useModulesDesactives();
  const userId = user?.id || '';
  const messagesNonLus = useMemo(() => messages.filter(m => {
    const toId = m.to_id
    const isRecipient = toId === userId || (Array.isArray(toId) && toId.includes(userId))
    const isCC = m.cc_id?.includes(userId)
    return (isRecipient || isCC)
      && !estMessageLuPar(m, userId)
      && !estMessageSupprimePour(m, userId)
  }).length, [messages, userId]);
  const [scrolled, setScrolled] = useState(false);
  const [showLeftArrow, setShowLeftArrow] = useState(false);
  const [showRightArrow, setShowRightArrow] = useState(false);
  const navRef = React.useRef<HTMLDivElement>(null);

  // Effet de scroll sur la navigation
  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 50);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Vérifier les flèches de défilement (mode rail horizontal sur mobile)
  useEffect(() => {
    const checkArrows = () => {
      if (navRef.current) {
        const { scrollLeft, scrollWidth, clientWidth } = navRef.current;
        setShowLeftArrow(scrollLeft > 0);
        setShowRightArrow(scrollLeft + clientWidth < scrollWidth - 10);
      }
    };
    checkArrows();
    window.addEventListener('resize', checkArrows);
    return () => window.removeEventListener('resize', checkArrows);
  }, [collapsed]);

  const scrollNav = (direction: 'left' | 'right') => {
    if (navRef.current) {
      const scrollAmount = 200;
      navRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth',
      });
    }
  };

  // Compter les écarts critiques pour le badge
  const nbEcartsCritiques = ecarts.filter(e =>
    e.niveau_risque === 'critique' &&
    e.statut !== 'cloture'
  ).length;
  const iaSuggestions = useAppStore(s => s.iaSuggestions || []);
  const nbSuggestionsIA = user?.role === 'admin'
    ? iaSuggestions.filter(s => aerodromes.some(a => a.id === s.aerodrome_id && !a.deleted_at)).length
    : 0;

  // Onglets certification/homologation dynamiques selon l'aérodrome de l'utilisateur
  const aerodromeId = user?.aerodrome_id
  const anacimRoles = ['admin', 'inspector', 'dg_anacim']
  const isAnacimRole = anacimRoles.includes(userRole)

  // ANACIM : voit tout. Autres rôles : visible seulement si leur aérodrome a un dossier
  const showCertification = isAnacimRole ||
    certifications.some(c => !aerodromeId || c.aerodrome_id === aerodromeId)
  const showHomologation = isAnacimRole ||
    homologations.some(h => !aerodromeId || h.aerodrome_id === aerodromeId)

  // Portail exploitant : afficher certification ou homologation selon le type d'aérodrome
  const operaerodrome = aerodromes.find(a => a.id === aerodromeId)
  const showOperatorCertification = !!operaerodrome && operaerodrome.type === 'international'
  const showOperatorHomologation = !!operaerodrome && operaerodrome.type === 'national'

  type NavModule = {
    id: string
    label: string
    icon: React.ElementType
    roles: string[]
    group: typeof GROUP_ORDER[number]
    badge?: number
    badgeVariant?: string
    condition?: boolean
  }

  // Tous les rôles utilisent id='dashboard' — DASHBOARD_BY_ROLE dispatche vers le bon composant
  const modules: NavModule[] = [
    { id: 'dashboard', label: 'Tableau de Bord', icon: LayoutDashboard, group: 'Pilotage', roles: ['admin', 'inspector', 'dg_anacim', 'dg_operator', 'focal_operator', 'staff_operator', 'guest'] },
    { id: 'usoap-aga', label: 'USOAP CMA – AGA', icon: Globe, group: 'Pilotage', roles: ['admin', 'inspector'] },
    // ── Modules ANACIM (admin, inspector, chef DNSA) ──
    { id: 'aerodromes', label: activeDepartement === 'DNA' ? 'Prestataires' : 'Aérodromes', icon: Plane, group: 'Référentiels', roles: ['admin', 'inspector', 'dg_operator'] },
    { id: 'certification', label: 'Certification', icon: ShieldCheck, group: 'Référentiels', roles: ['admin', 'inspector'], condition: showCertification },
    { id: 'homologation', label: 'Homologation', icon: Scale, group: 'Référentiels', roles: ['admin', 'inspector'], condition: showHomologation },
    { id: 'planning', label: 'Planning', icon: CalendarDays, group: 'Surveillance', roles: ['admin', 'inspector'], badge: nbSuggestionsIA, badgeVariant: 'warning' },
    { id: 'surveillance', label: 'Surveillance', icon: Eye, group: 'Surveillance', roles: ['admin', 'inspector'] },
    { id: 'plans-actions', label: 'Écarts & PAC', icon: Flame, group: 'Surveillance', roles: ['admin', 'inspector'], badge: nbEcartsCritiques, badgeVariant: 'danger' },
    { id: 'registres', label: 'Registres', icon: BookOpen, group: 'Ressources', roles: ['admin', 'inspector'] },
    { id: 'dossiers', label: 'Dossiers', icon: FolderOpen, group: 'Ressources', roles: ['admin', 'inspector'] },
    { id: 'formation', label: 'Formation', icon: GraduationCap, group: 'Ressources', roles: ['admin', 'inspector'] },
    { id: 'kit', label: 'Kit Inspecteur', icon: Briefcase, group: 'Ressources', roles: ['admin', 'inspector'] },
    { id: 'evenements', label: 'Événements', icon: AlertTriangle, group: 'Surveillance', roles: ['admin', 'inspector'] },
    { id: 'enquetes', label: 'Enquêtes', icon: MessageSquare, group: 'Surveillance', roles: ['admin', 'inspector'] },
    { id: 'messagerie', label: 'Messagerie', icon: Mail, group: 'Échanges', roles: ['admin', 'inspector'], badge: messagesNonLus, badgeVariant: 'primary', condition: true },
    { id: 'risque', label: 'Profil Risque', icon: Activity, group: 'Analyse', roles: ['admin', 'inspector', 'focal_operator'] },
    { id: 'charge', label: 'Charge Travail', icon: ListTodo, group: 'Analyse', roles: ['admin', 'inspector'] },
    // ── Modules DG ANACIM (stratégique national) ──
    { id: 'dg-pilotage-securite', label: 'Pilotage Sécurité', icon: Flame, group: 'Pilotage', roles: ['dg_anacim'], badge: nbEcartsCritiques, badgeVariant: 'danger' },
    { id: 'dg-conformite-controle', label: 'Conformité & Contrôle', icon: CalendarDays, group: 'Pilotage', roles: ['dg_anacim'] },
    { id: 'dg-decisions-impact', label: 'Décisions & Impact', icon: Target, group: 'Pilotage', roles: ['dg_anacim'] },
    { id: 'dg-usoap-aga', label: 'Pilotage stratégique USOAP CMA - AGA', icon: Globe, group: 'Pilotage', roles: ['dg_anacim'] },
    // ── Modules admin exclusifs ──
    { id: 'utilisateurs', label: 'Utilisateurs', icon: Users, group: 'Administration', roles: ['admin'] },
    { id: 'audit', label: 'Journal Audit', icon: FileSearch, group: 'Administration', roles: ['admin'] },
    { id: 'codes', label: "Codes d'Accès", icon: Key, group: 'Administration', roles: ['admin'] },
    { id: 'parametres', label: 'Paramètres', icon: Settings, group: 'Administration', roles: ['admin', 'inspector', 'dg_anacim', 'dg_operator', 'focal_operator', 'staff_operator', 'guest'] },
    { id: 'ml-monitoring', label: 'ML Monitoring', icon: Activity, group: 'Analyse', roles: ['admin', 'inspector'] },
    { id: 'agents', label: 'AERORISQ WORKPLACE', icon: AerorisqMark, group: 'Analyse', roles: ['admin', 'inspector', 'dg_anacim', 'guest'] },
    // ── Portail exploitant ──
    { id: 'operator-situation-securite', label: 'Situation Sécurité', icon: Flame, group: 'Portail exploitant', roles: ['dg_operator'], badge: nbEcartsCritiques, badgeVariant: 'danger' },
    { id: 'operator-conformite-echeances', label: 'Conformité & Échéances', icon: CalendarDays, group: 'Portail exploitant', roles: ['dg_operator'] },
    { id: 'operator-impact-decisions', label: 'Impact & Décisions', icon: Target, group: 'Portail exploitant', roles: ['dg_operator'] },
    { id: 'operator-planning', label: 'Mon Planning', icon: ListTodo, group: 'Portail exploitant', roles: ['focal_operator'] },
    { id: 'operator-ecarts', label: 'Écarts & PAC', icon: Flame, group: 'Portail exploitant', roles: ['focal_operator'], badge: nbEcartsCritiques, badgeVariant: 'danger' },
    { id: 'operator-certification', label: 'Certification', icon: ShieldCheck, group: 'Portail exploitant', roles: ['focal_operator'], condition: showOperatorCertification },
    { id: 'operator-homologation', label: 'Homologation', icon: Scale, group: 'Portail exploitant', roles: ['focal_operator'], condition: showOperatorHomologation },
    { id: 'operator-evenements', label: 'Événements', icon: AlertCircle, group: 'Portail exploitant', roles: ['focal_operator', 'staff_operator'] },
    { id: 'operator-documentations', label: 'Kit Références', icon: FileText, group: 'Ressources', roles: ['focal_operator', 'staff_operator', 'guest'] },
    { id: 'operator-enquetes', label: 'Enquêtes', icon: MessageCircle, group: 'Portail exploitant', roles: ['focal_operator'] },
    { id: 'operator-archives', label: 'Archives', icon: Archive, group: 'Ressources', roles: ['focal_operator'] },
    { id: 'operator-messagerie', label: 'Messagerie', icon: Mail, group: 'Échanges', roles: ['dg_operator', 'focal_operator', 'staff_operator'], badge: messagesNonLus, badgeVariant: 'primary', condition: true },
  ]

  // Filtrer par rôle, condition optionnelle ET modules exclus par département
  const excludedModules = getModulesExclus(activeDepartement)
  const filteredModules = modules.filter(m =>
    (!estExpertTemporaire || m.id === 'surveillance')
    && m.roles.includes(userRole)
    && (m.condition === undefined || m.condition)
    && !excludedModules.includes(m.id)
    && !modulesDesactives.includes(m.id)
  );

  const groups = GROUP_ORDER
    .map(label => ({ label, items: filteredModules.filter(m => m.group === label) }))
    .filter(g => g.items.length > 0)

  const operatorRoles = ['dg_operator', 'focal_operator', 'staff_operator'];

  return (
    <nav
      className={`app-nav ${scrolled ? 'is-scrolled' : ''} ${collapsed ? 'is-collapsed' : ''}`}
      data-role={userRole}
      aria-label="Navigation principale"
    >
      {showLeftArrow && (
        <button
          onClick={() => scrollNav('left')}
          className="nav-scroll-btn left group"
          aria-label="Défiler vers la gauche"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      )}

      <div
        ref={navRef}
        className="nav-container"
        style={{ scrollBehavior: 'smooth' }}
      >
        <TooltipProvider delayDuration={300}>
          {groups.map(group => (
            <div className="nav-group" key={group.label}>
              <div className="nav-group-label">{group.label}</div>
              {group.items.map((module) => {
                const Icon = module.icon;
                const isActive =
                  activeModule === module.id ||
                  (operatorRoles.includes(userRole) &&
                    activeModule === 'dashboard' &&
                    module.id === 'operator-dashboard');

                return (
                  <Tooltip key={module.id}>
                    <TooltipTrigger asChild>
                      <button
                        className={`nav-item ${isActive ? 'active' : ''}`}
                        onClick={() => onModuleChange(module.id)}
                        aria-current={isActive ? 'page' : undefined}
                      >
                        <Icon className="nav-icon" />
                        <span className="nav-label">{module.label}</span>
                        {(module.badge ?? 0) > 0 && (
                          <Badge
                            variant={module.badgeVariant as any || 'danger'}
                            className={`badge nav-badge ${module.badgeVariant === 'danger' ? 'danger' : module.badgeVariant === 'warning' ? 'warning' : module.badgeVariant === 'primary' ? 'primary' : 'neutral'}`}
                          >
                            {module.badge && module.badge > 99 ? '99+' : module.badge}
                          </Badge>
                        )}
                      </button>
                    </TooltipTrigger>
                    <TooltipContent className="tooltip-text" side="right">
                      <p className="text-small font-medium">{module.label}</p>
                      {(module.badge ?? 0) > 0 && (
                        <p className="text-xs text-muted mt-0.5">{module.badge} élément(s) en attente</p>
                      )}
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          ))}
        </TooltipProvider>
      </div>

      {showRightArrow && (
        <button
          onClick={() => scrollNav('right')}
          className="nav-scroll-btn right group"
          aria-label="Défiler vers la droite"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      )}
    </nav>
  );
}
