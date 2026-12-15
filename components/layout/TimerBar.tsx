// components/layout/TimerBar.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { Clock, Calendar, Timer } from 'lucide-react'
import { useAppStore } from '@/lib/store';
import { SyncStatus } from './SyncStatus';

/**
 * Bandeau d'état haut de page.
 *
 * Version « console d'exploitation » : l'information utile seulement (date,
 * heure locale, durée de session, état de synchronisation). Les animations
 * radar/avion ont été retirées : sur un shift de 8 h, elles distraient sans
 * apporter d'information.
 */
export function TimerBar() {
  const [currentTime, setCurrentTime] = useState(new Date());
  const [sessionStart] = useState(new Date());
  const [elapsed, setElapsed] = useState('00:00:00');
  const user = useAppStore(s => s.user);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
      const diff = Math.floor((Date.now() - sessionStart.getTime()) / 1000);
      const hours = Math.floor(diff / 3600).toString().padStart(2, '0');
      const minutes = Math.floor((diff % 3600) / 60).toString().padStart(2, '0');
      const seconds = (diff % 60).toString().padStart(2, '0');
      setElapsed(`${hours}:${minutes}:${seconds}`);
    }, 1000);
    return () => clearInterval(timer);
  }, [sessionStart]);

  const formatDate = (date: Date) =>
    date.toLocaleDateString('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

  const formatTime = (date: Date) =>
    date.toLocaleTimeString('fr-FR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

  return (
    <div className="timer-bar" data-role={user?.role}>
      <div className="status-left">
        <span className="status-item">
          <Calendar aria-hidden="true" />
          <span className="status-date">{formatDate(currentTime)}</span>
        </span>
      </div>

      <div className="status-right">
        <span className="status-item">
          <Clock aria-hidden="true" />
          <span className="status-clock">{formatTime(currentTime)}</span>
        </span>

        <span className="status-divider" aria-hidden="true" />

        <span className="status-item" title="Temps de connexion">
          <Timer aria-hidden="true" />
          <span className="status-label">Session</span>
          <span className="status-clock" style={{ fontSize: '11px' }}>{elapsed}</span>
        </span>

        <span className="status-divider" aria-hidden="true" />

        <SyncStatus compact />

        <span className="status-live">En ligne</span>
      </div>
    </div>
  );
}
