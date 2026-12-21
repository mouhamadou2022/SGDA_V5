// lib/__tests__/aerorisqWorkplace.test.ts
// AERORISQ WORKPLACE : visibilité du module par rôle et libellé unique
// (sans dupliquer les permissions ni les modules existants).

import { moduleAutorise, modulesPourRole } from '../config';
import { libelleModule, MODULE_CATALOG } from '../moduleCatalog';
import { MODULES_OPTIONNELS } from '../modulesSettings';

describe('AERORISQ WORKPLACE — rôle invité et catalogue', () => {
  test('l’invité accède à AERORISQ WORKPLACE en consultation', () => {
    expect(moduleAutorise('guest', 'agents')).toBe(true);
    const modules = modulesPourRole('guest');
    expect(modules).toEqual(expect.arrayContaining(['dashboard', 'operator-documentations', 'agents']));
  });

  test('les rôles ANACIM historiques conservent l’accès', () => {
    expect(moduleAutorise('admin', 'agents')).toBe(true);
    expect(moduleAutorise('inspector', 'agents')).toBe(true);
    expect(moduleAutorise('dg_anacim', 'agents')).toBe(true);
    expect(moduleAutorise('focal_operator', 'agents')).toBe(false);
  });

  test('le libellé est harmonisé dans le catalogue et les réglages', () => {
    expect(libelleModule('agents')).toBe('AERORISQ WORKPLACE');
    const entree = MODULE_CATALOG.find(m => m.id === 'agents');
    expect(entree?.label).toBe('AERORISQ WORKPLACE');
    expect(entree?.roles).toEqual(expect.arrayContaining(['admin', 'inspector', 'dg_anacim', 'guest']));
    const option = MODULES_OPTIONNELS.find(m => m.id === 'agents');
    expect(option?.label).toBe('AERORISQ WORKPLACE');
  });
});
