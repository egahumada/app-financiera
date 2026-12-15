// Adaptador de persistencia IndexedDB con respaldo en memoria para entornos de prueba Node.

const DB_NAME = 'mi_control_financiero_db';
const DB_VERSION = 5;

const STORES = [
  { name: 'financial_periods', keyPath: 'id', indexes: [{ name: 'month_key', keyPath: 'month_key', unique: true }] },
  { name: 'incomes', keyPath: 'id', indexes: [{ name: 'period_id', keyPath: 'period_id', unique: false }] },
  { name: 'expenses', keyPath: 'id', indexes: [{ name: 'period_id', keyPath: 'period_id', unique: false }, { name: 'category', keyPath: 'category', unique: false }] },
  { name: 'category_budgets', keyPath: 'id', indexes: [{ name: 'period_id', keyPath: 'period_id', unique: false }] },
  { name: 'bill_templates', keyPath: 'id', indexes: [] },
  { name: 'bill_instances', keyPath: 'id', indexes: [{ name: 'period_id', keyPath: 'period_id', unique: false }] },
  { name: 'bill_payments', keyPath: 'id', indexes: [{ name: 'period_id', keyPath: 'period_id', unique: false }, { name: 'bill_instance_id', keyPath: 'bill_instance_id', unique: false }] },
  { name: 'debts', keyPath: 'id', indexes: [{ name: 'status', keyPath: 'status', unique: false }] },
  { name: 'debt_payments', keyPath: 'id', indexes: [{ name: 'debt_id', keyPath: 'debt_id', unique: false }, { name: 'period_id', keyPath: 'period_id', unique: false }] },
  { name: 'savings_goals', keyPath: 'id', indexes: [{ name: 'status', keyPath: 'status', unique: false }] },
  { name: 'savings_movements', keyPath: 'id', indexes: [{ name: 'goal_id', keyPath: 'goal_id', unique: false }, { name: 'period_id', keyPath: 'period_id', unique: false }] },
  { name: 'recurring_rules', keyPath: 'id', indexes: [{ name: 'is_active', keyPath: 'is_active', unique: false }] },
  { name: 'recurring_occurrences', keyPath: 'id', indexes: [{ name: 'rule_id', keyPath: 'rule_id', unique: false }, { name: 'status', keyPath: 'status', unique: false }, { name: 'occurrence_key', keyPath: 'occurrence_key', unique: true }] },
  { name: 'monthly_closures', keyPath: 'id', indexes: [{ name: 'month_key', keyPath: 'month_key', unique: true }] },
  { name: 'reminder_preferences', keyPath: 'id', indexes: [] },
  { name: 'assistant_conversations', keyPath: 'id', indexes: [{ name: 'updated_at', keyPath: 'updated_at', unique: false }] },
  { name: 'assistant_messages', keyPath: 'id', indexes: [{ name: 'conversation_id', keyPath: 'conversation_id', unique: false }] },
  { name: 'meta', keyPath: 'key', indexes: [] },
];

export class IndexedDBAdapter {
  constructor({ dbName = DB_NAME, useMemoryOnly = false } = {}) {
    this.dbName = dbName;
    this.useMemoryOnly = useMemoryOnly || typeof indexedDB === 'undefined';
    this._dbPromise = null;
    this._memory = new Map();
    for (const s of STORES) {
      this._memory.set(s.name, new Map());
    }
  }

  async _open() {
    if (this.useMemoryOnly) return null;
    if (this._dbPromise) return this._dbPromise;

    this._dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, DB_VERSION);
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        for (const def of STORES) {
          let store;
          if (!db.objectStoreNames.contains(def.name)) {
            store = db.createObjectStore(def.name, { keyPath: def.keyPath });
          } else {
            store = event.target.transaction.objectStore(def.name);
          }
          for (const idx of def.indexes) {
            if (!store.indexNames.contains(idx.name)) {
              store.createIndex(idx.name, idx.keyPath, { unique: Boolean(idx.unique) });
            }
          }
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('No se pudo abrir IndexedDB.'));
    });

    return this._dbPromise;
  }

  _keyField(storeName) {
    return storeName === 'meta' ? 'key' : 'id';
  }

  async getAll(storeName) {
    if (this.useMemoryOnly) {
      return Array.from(this._memory.get(storeName)?.values() || []).map((item) => structuredClone(item));
    }
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async getByKey(storeName, key) {
    if (this.useMemoryOnly) {
      const item = this._memory.get(storeName)?.get(key);
      return item ? structuredClone(item) : null;
    }
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async getByIndex(storeName, indexName, value) {
    if (this.useMemoryOnly) {
      const all = await this.getAll(storeName);
      return all.filter((item) => item?.[indexName] === value);
    }
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const idx = store.index(indexName);
      const req = idx.getAll(value);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async put(storeName, record) {
    const keyField = this._keyField(storeName);
    if (this.useMemoryOnly) {
      const clone = structuredClone(record);
      this._memory.get(storeName).set(clone[keyField], clone);
      return structuredClone(clone);
    }
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.put(record);
      req.onsuccess = () => resolve(record);
      req.onerror = () => reject(req.error);
    });
  }

  async putMany(storeName, records = []) {
    if (!records.length) return [];
    if (this.useMemoryOnly) {
      const keyField = this._keyField(storeName);
      const map = this._memory.get(storeName);
      for (const rec of records) {
        const clone = structuredClone(rec);
        map.set(clone[keyField], clone);
      }
      return records.map((r) => structuredClone(r));
    }
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      for (const rec of records) {
        store.put(rec);
      }
      tx.oncomplete = () => resolve(records);
      tx.onerror = () => reject(tx.error);
    });
  }

  async delete(storeName, key) {
    if (this.useMemoryOnly) {
      this._memory.get(storeName)?.delete(key);
      return true;
    }
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.delete(key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  async clearStore(storeName) {
    if (this.useMemoryOnly) {
      this._memory.get(storeName)?.clear();
      return true;
    }
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.clear();
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }
}
