'use client';

import React, { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAppStore } from '@/lib/store';
import SurveillanceReconciliation from '@/components/modules/surveillance/SurveillanceReconciliation';
import { estExpertTemporaire } from '@/lib/certification/perimetreExpertTemporaire';
import { Shield } from 'lucide-react';

export default function ReconciliationPage() {
  const params = useParams();
  const router = useRouter();
  const surveillanceId = params.id as string;
  const user = useAppStore(s => s.user);

  useEffect(() => {
    if (user?.role) {
      document.body.setAttribute('data-role', user.role);
      return () => { document.body.removeAttribute('data-role'); };
    }
  }, [user?.role]);

  if (estExpertTemporaire(user)) {
    return (
      <div className="min-h-screen bg-background p-6 flex items-center justify-center">
        <div className="text-center max-w-md space-y-3">
          <Shield className="w-8 h-8 mx-auto text-danger" />
          <p className="font-semibold text-foreground text-lg">Accès limité à votre mission</p>
          <p className="text-sm text-muted-foreground">La réconciliation n’est pas requise pour la mission d’expert externe.</p>
          <button onClick={() => router.push(`/surveillance/${surveillanceId}`)} className="btn btn-primary">Retour à la mission</button>
        </div>
      </div>
    );
  }

  return (
    <SurveillanceReconciliation
      surveillanceId={surveillanceId}
      onBack={() => router.push(`/surveillance/${surveillanceId}`)}
    />
  );
}
