// components/modules/planning/WorkloadView.tsx
// VERSION CORRIGÉE AVEC DONNÉES RÉELLES ET IA
'use client';

import React, { useMemo, useState } from 'react'
import { AlertTriangle, Users, BarChart3 } from 'lucide-react';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Card } from '@/components/ui/card';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import { useAppStore } from '@/lib/store';
import { missionChevaucheMois, joursChevauchementMois, joursOuvresDuMois } from '@/lib/planning';

interface WorkloadViewProps {
  userRole: string;
}

interface LigneCharge {
  inspecteurId: string;
  nom: string;
  prenom: string;
  missions: number;
  joursTerrain: number;
  tauxOccupation: number;
  enAlerte: boolean;
  competences: string[];
}

// Mois couverts par le sélecteur de charge : générés dynamiquement de début d'année
// précédente à fin d'année suivante (rien de hardcodé — s'adapte à l'année courante).
function genererMoisOptions(): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = []
  const now = new Date()
  const cursor = new Date(now.getFullYear() - 1, 0, 1)
  const fin = new Date(now.getFullYear() + 1, 11, 31)
  while (cursor <= fin) {
    const value = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`
    options.push({
      value,
      label: cursor.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }),
    })
    cursor.setMonth(cursor.getMonth() + 1)
  }
  return options
}

const MOIS_OPTIONS = genererMoisOptions();

const focusClass = "focus:outline-none focus:shadow-[0_0_0_2px_var(--s-accent)] focus:border-transparent transition-all"
const selectStyle = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E")`,
  backgroundPosition: 'right 0.75rem center',
  backgroundRepeat: 'no-repeat'
}

export function WorkloadView({ userRole }: WorkloadViewProps) {
  const plannings = useAppStore(s => s.plannings);
  const aerodromes = useAppStore(s => s.aerodromes);
  const utilisateurs = useAppStore(s => s.utilisateurs);

  const moisCourant = new Date().toISOString().slice(0, 7);
  const [moisSelectionne, setMoisSelectionne] = useState(moisCourant);
  const [aerodromeFiltre, setAerodromeFiltre] = useState('Tous');
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 20;

  // Récupérer les vrais inspecteurs depuis le store
  const inspecteursReels = useMemo(() => {
    return utilisateurs.filter(u => u.role === 'inspector' && u.statut !== 'inactif');
  }, [utilisateurs]);

  // Plannings qui chevauchent le mois sélectionné (même partiellement).
  // Cause racine : le filtre `date_debut.startsWith(mois)` ratait les missions
  // à cheval sur deux mois et imputait tous leurs jours au mois de début.
  const planningsFiltres = useMemo(() => {
    return plannings.filter((p) => {
      if (p.deleted_at || p.est_proposition) return false
      const dansLeMois = missionChevaucheMois(p.date_debut, p.date_fin, moisSelectionne);
      const dansAerodrome =
        aerodromeFiltre === 'Tous'
          ? true
          : aerodromes.find((a) => a.id === p.aerodrome_id)?.code_oaci === aerodromeFiltre;
      return dansLeMois && dansAerodrome;
    });
  }, [plannings, moisSelectionne, aerodromeFiltre, aerodromes]);

  // Calculer la charge de travail réelle (jours proratisés au mois affiché,
  // jours ouvrés réels du mois au lieu du « 22 » fixe).
  const lignesCharge = useMemo<LigneCharge[]>(() => {
    if (inspecteursReels.length === 0) return [];
    const joursOuvres = joursOuvresDuMois(moisSelectionne);

    return inspecteursReels.map((insp) => {
      const missionsInsp = planningsFiltres.filter(
        (p) => p.chef_id === insp.id || (p.equipe_ids ?? []).includes(insp.id)
      );

      // Seuls les jours situés dans le mois comptent (missions à cheval).
      let totalJours = 0;
      missionsInsp.forEach(p => {
        totalJours += joursChevauchementMois(p.date_debut, p.date_fin, moisSelectionne);
      });

      const missions = missionsInsp.length;
      const joursTerrain = totalJours;
      const tauxOccupation = Math.min(100, Math.round((joursTerrain / joursOuvres) * 100));
      const enAlerte = joursTerrain >= joursOuvres;

      const competences = insp.competences?.map((c) => c.domaine) || [];

      return {
        inspecteurId: insp.id,
        nom: insp.nom,
        prenom: insp.prenom,
        missions,
        joursTerrain,
        tauxOccupation,
        enAlerte,
        competences,
      };
    });
  }, [inspecteursReels, planningsFiltres, moisSelectionne]);

  const inspecteursSurcharges = lignesCharge.filter((l) => l.enAlerte);
  const inspecteursDisponibles = lignesCharge.filter((l) => !l.enAlerte && l.tauxOccupation < 50);

  const dataChart = lignesCharge.map((l) => ({
    nom: l.prenom?.substring(0, 1) + '. ' + l.nom,
    missions: l.missions,
    jours: l.joursTerrain,
    alerte: l.enAlerte,
  }));

  const getStatusBadge = (enAlerte: boolean, tauxOccupation: number) => {
    if (enAlerte) return <span className="badge danger text-xs">Surcharge</span>;
    if (tauxOccupation >= 70) return <span className="badge warning text-xs">Chargé</span>;
    if (tauxOccupation >= 40) return <span className="badge primary text-xs">Modéré</span>;
    return <span className="badge success text-xs">Disponible</span>;
  };

  const moisLabel = MOIS_OPTIONS.find((m) => m.value === moisSelectionne)?.label || moisSelectionne;

  return (
    <div className="space-y-6 animate-fade-up" data-role={userRole}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 flex-wrap">
          <BarChart3 className="h-5 w-5 text-brand" aria-hidden="true" />
          <h2 className="heading-4 text-brand">Charge de travail des inspecteurs</h2>
          <span className="badge neutral capitalize">{moisLabel}</span>
        </div>

        <div className="flex flex-wrap gap-3">
          <select
            aria-label="Sélectionner le mois"
            value={moisSelectionne}
            onChange={(e) => setMoisSelectionne(e.target.value)}
            className={`form-select w-44 h-9 text-sm ${focusClass}`}
            style={selectStyle}
          >
            {MOIS_OPTIONS.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>

          <select
            aria-label="Filtrer par aérodrome"
            value={aerodromeFiltre}
            onChange={(e) => setAerodromeFiltre(e.target.value)}
            className={`form-select w-36 h-9 text-sm ${focusClass}`}
            style={selectStyle}
          >
            <option value="Tous">Tous les aérodromes</option>
            {aerodromes.map((a) => (
              <option key={a.id} value={a.code_oaci}>{a.code_oaci}</option>
            ))}
          </select>
        </div>
      </div>

      {inspecteursSurcharges.length > 0 && (
        <div role="alert" className="alert alert-error">
          <AlertTriangle className="alert-icon" aria-hidden="true" />
          <div className="alert-content">
            <div className="alert-title">{inspecteursSurcharges.length} inspecteur(s) en surcharge</div>
            <div className="alert-description">
              {inspecteursSurcharges.map((i) => `${i.prenom} ${i.nom}`).join(', ')}.
              Charge ≥ 100 % des jours ouvrés du mois ({joursOuvresDuMois(moisSelectionne)} j). Envisagez de redistribuer les missions.
            </div>
          </div>
        </div>
      )}

      {inspecteursDisponibles.length > 0 && !inspecteursSurcharges.length && (
        <div className="alert alert-success">
          <Users className="alert-icon" aria-hidden="true" />
          <div className="alert-content">
            <div className="alert-title">{inspecteursDisponibles.length} inspecteur(s) disponible(s)</div>
            <div className="alert-description">
              {inspecteursDisponibles.slice(0, 3).map((i) => `${i.prenom} ${i.nom}`).join(', ')}
              {inspecteursDisponibles.length > 3 && ` et ${inspecteursDisponibles.length - 3} autre(s)`} ont une charge légère.
            </div>
          </div>
        </div>
      )}

      <Card title="Missions planifiées par inspecteur">
        {lignesCharge.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <Users className="w-10 h-10 mx-auto mb-2 opacity-30" />
            <p className="text-sm">Aucun inspecteur trouvé</p>
            <p className="text-xs">Vérifiez que des inspecteurs sont configurés dans l&apos;application</p>
          </div>
        ) : (
          <div
            role="img"
            aria-label={`Répartition des missions par inspecteur pour ${moisLabel} : ${lignesCharge.map(l => `${l.prenom} ${l.nom}, ${l.missions} mission(s), ${l.joursTerrain} jour(s) terrain`).join(' ; ')}`}
          >
            <ResponsiveContainer width="100%" height={Math.max(220, lignesCharge.length * 35)}>
              <BarChart layout="vertical" data={dataChart} margin={{ top: 4, right: 20, left: 80, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="nom" tick={{ fontSize: 12 }} width={80} />
                <Tooltip
                  formatter={(value, name) => name === 'missions' ? [`${value} missions`, 'Missions'] : [`${value} jours`, 'Jours terrain']}
                  contentStyle={{ backgroundColor: 'var(--background)', borderColor: 'var(--border)', color: 'var(--foreground)' }}
                />
                <Bar dataKey="missions" radius={[0, 4, 4, 0]}>
                  {dataChart.map((entry, index) => (
                    <Cell key={index} fill={entry.alerte ? 'var(--s-danger)' : 'var(--s-accent)'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      {(() => {
        const columns: Column<LigneCharge>[] = [
          { key: 'inspecteur', header: 'Inspecteur', render: (ligne) => <span className="font-medium text-foreground">{ligne.prenom} {ligne.nom}</span> },
          { key: 'competences', header: 'Compétences', render: (ligne) => <div className="flex flex-wrap gap-1">{ligne.competences.slice(0, 2).map((c, i) => (<span key={i} className="badge outline text-[11px]">{c}</span>))}{ligne.competences.length > 2 && (<span className="text-[11px] text-muted-foreground">+{ligne.competences.length - 2}</span>)}</div> },
          { key: 'missions', header: 'Missions', className: 'text-right', render: (ligne) => <span className="text-foreground">{ligne.missions}</span> },
          { key: 'joursTerrain', header: 'Jours terrain', className: 'text-right', render: (ligne) => <span className="text-foreground">{ligne.joursTerrain} j</span> },
          { key: 'tauxOccupation', header: 'Taux occupation', className: 'text-right', render: (ligne) => <span className="text-foreground">{ligne.tauxOccupation}%</span> },
          { key: 'statut', header: 'Statut', render: (ligne) => getStatusBadge(ligne.enAlerte, ligne.tauxOccupation) },
        ]
        const paginatedData = lignesCharge.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
        return (
          <DataTable
            data={paginatedData}
            columns={columns}
            keyExtractor={(ligne) => ligne.inspecteurId}
            emptyState={{ title: 'Aucune donnée de charge disponible' }}
            pagination={{ total: lignesCharge.length, current: currentPage, pageSize: PAGE_SIZE, onPageChange: setCurrentPage }}
            cardProps={{
              icon: <Users className="h-4 w-4 text-brand" aria-hidden="true" />,
              title: `Détail par inspecteur (${lignesCharge.length})`,
              className: "[&>div:last-child]:p-0",
            }}
          />
        )
      })()}

      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 rounded-full bg-danger" aria-hidden="true" />
          <span>Surcharge (≥100 % jours ouvrés)</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 rounded-full bg-warning" aria-hidden="true" />
          <span>Chargé (70-100%)</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 rounded-full bg-brand" aria-hidden="true" />
          <span>Modéré (40-70%)</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 rounded-full bg-success" aria-hidden="true" />
          <span>Disponible (&lt;40%)</span>
        </div>
      </div>
    </div>
  );
}

export default WorkloadView;
