import test from 'node:test';
import assert from 'node:assert/strict';

import { IndexedDBAdapter } from '../src/data/indexeddb-adapter.js';
import { FinanceRepository } from '../src/data/repository.js';
import { SupabaseClient } from '../src/data/supabase-client.js';

function createMockSupabaseFetch() {
  const db = {
    financial_periods: [],
    incomes: [],
    bill_templates: [],
    bill_instances: [],
    bill_payments: [],
  };

  const fetchImpl = async (url, options = {}) => {
    const u = new URL(url);
    const method = (options.method || 'GET').toUpperCase();
    const body = options.body ? JSON.parse(options.body) : null;

    if (u.pathname === '/auth/v1/token') {
      return new Response(
        JSON.stringify({
          access_token: 'mock-jwt-token',
          refresh_token: 'mock-refresh-token',
          user: { id: 'user-123', email: body.email },
        }),
        { status: 200 }
      );
    }

    if (u.pathname.startsWith('/rest/v1/')) {
      const table = u.pathname.replace('/rest/v1/', '');
      const store = db[table];
      if (!store) {
        return new Response(JSON.stringify({ message: `Tabla desconocida ${table}` }), {
          status: 404,
        });
      }

      if (method === 'GET') {
        const userFilter = u.searchParams.get('user_id');
        const rows = userFilter
          ? store.filter((r) => `eq.${r.user_id}` === userFilter)
          : store;
        return new Response(JSON.stringify(rows), { status: 200 });
      }

      if (method === 'POST') {
        const list = Array.isArray(body) ? body : [body];
        for (const row of list) {
          const idx = store.findIndex((r) => r.id === row.id);
          if (idx >= 0) store[idx] = row;
          else store.push(row);
        }
        return new Response(JSON.stringify(list), { status: 201 });
      }

      if (method === 'DELETE') {
        const idParam = u.searchParams.get('id');
        db[table] = store.filter((r) => `eq.${r.id}` !== idParam);
        return new Response(JSON.stringify([]), { status: 200 });
      }
    }

    return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
  };

  return { db, fetchImpl };
}

test('Sincronización segura con Supabase (Auth + respaldo + recarga desde la nube)', async () => {
  const { db, fetchImpl } = createMockSupabaseFetch();
  const supabase = new SupabaseClient({
    url: 'https://demo.supabase.co',
    anonKey: 'sb_publishable_demo_key_1234567890',
    fetchImpl,
  });

  await supabase.signInWithPassword({ email: 'enzo@ejemplo.cl', password: 'secret' });

  const local1 = new IndexedDBAdapter({ useMemoryOnly: true });
  const repo1 = new FinanceRepository({ storage: local1, supabase });
  await repo1.init({ seedSamplesOnFirstRun: true });
  await repo1.addIncome({
    concept: 'Sueldo líquido',
    amount: 1300000,
    incomeDate: '2026-12-05',
  });

  assert.equal(db.financial_periods.length, 1);
  assert.equal(db.bill_templates.length, 9);
  assert.equal(db.bill_instances.length, 9);
  assert.equal(db.incomes.length, 1);

  // Simular segundo dispositivo / recarga desde cero conectando a la nube
  const local2 = new IndexedDBAdapter({ useMemoryOnly: true });
  const repo2 = new FinanceRepository({ storage: local2, supabase });
  await repo2.syncWithSupabase();
  const restored = await repo2.getState();

  assert.equal(restored.periods.length, 1);
  assert.equal(restored.bills.length, 9);
  assert.equal(restored.incomes.length, 1);
  assert.equal(restored.summary.totalIncome, 1300000);
});
