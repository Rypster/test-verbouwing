import React, { useState } from 'react';
import { RenovationJob, JobCategory, CostModel, JobStatus } from '../types';
import { X, Plus, Check } from 'lucide-react';

interface JobModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (job: Omit<RenovationJob, 'id' | 'assignedItemIds'>) => void;
  initialJob?: RenovationJob | null;
}

const CATEGORIES: JobCategory[] = [
  'Stucen',
  'Schilderen',
  'Vloer leggen',
  'Sloopwerk',
  'Elektra',
  'Loodgieter',
  'Isolatie',
  'Tegelen',
  'Timmerwerk',
  'Diversen',
];

const COLORS = ['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6', '#ef4444'];

export const JobModal: React.FC<JobModalProps> = ({ isOpen, onClose, onSave, initialJob }) => {
  const [title, setTitle] = useState(initialJob?.title || '');
  const [category, setCategory] = useState<JobCategory>(initialJob?.category || 'Stucen');
  const [color, setColor] = useState(initialJob?.color || '#3b82f6');
  const [costModel, setCostModel] = useState<CostModel>(initialJob?.costModel || 'per_m2');
  const [unitPrice, setUnitPrice] = useState<number>(initialJob?.unitPrice || 25);
  const [fixedPrice, setFixedPrice] = useState<number>(initialJob?.fixedPrice || 0);
  const [status, setStatus] = useState<JobStatus>(initialJob?.status || 'todo');
  const [notes, setNotes] = useState(initialJob?.notes || '');

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    onSave({
      title,
      category,
      color,
      costModel,
      unitPrice,
      fixedPrice,
      status,
      notes,
    });

    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md p-6 shadow-2xl text-slate-100">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <h3 className="font-bold text-lg text-amber-400">
            {initialJob ? 'Klus Bewerken' : 'Nieuwe Klus Toevoegen'}
          </h3>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-300">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">
              Titel van de Klus
            </label>
            <input
              type="text"
              placeholder="bijv. Muren Stucen & Sausklaar Maken"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 outline-none focus:border-amber-500"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">Categorie</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as JobCategory)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none focus:border-amber-500"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">Kleur Label</label>
              <div className="flex gap-1.5 pt-1">
                {COLORS.map((col) => (
                  <button
                    type="button"
                    key={col}
                    onClick={() => setColor(col)}
                    className={`w-6 h-6 rounded-full border-2 transition ${
                      color === col ? 'border-white scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: col }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">Prijsmodel</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCostModel('per_m2')}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition border ${
                  costModel === 'per_m2'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-semibold'
                    : 'bg-slate-950 text-slate-400 border-slate-800'
                }`}
              >
                Per m² (€ / m²)
              </button>

              <button
                type="button"
                onClick={() => setCostModel('per_m1')}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition border ${
                  costModel === 'per_m1'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-semibold'
                    : 'bg-slate-950 text-slate-400 border-slate-800'
                }`}
              >
                Per m1 (€ / m1)
              </button>

              <button
                type="button"
                onClick={() => setCostModel('per_piece')}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition border ${
                  costModel === 'per_piece'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-semibold'
                    : 'bg-slate-950 text-slate-400 border-slate-800'
                }`}
              >
                Per Stuk (€ / st.)
              </button>

              <button
                type="button"
                onClick={() => setCostModel('fixed')}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition border ${
                  costModel === 'fixed'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-semibold'
                    : 'bg-slate-950 text-slate-400 border-slate-800'
                }`}
              >
                Vaste Prijs (€)
              </button>
            </div>
          </div>

          {costModel === 'fixed' ? (
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Totaal Vaste Prijs (€)
              </label>
              <input
                type="number"
                step="5"
                value={fixedPrice}
                onChange={(e) => setFixedPrice(Number(e.target.value))}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 outline-none focus:border-amber-500"
              />
            </div>
          ) : (
            <div>
              <label className="text-xs font-semibold text-slate-400 block mb-1">
                Eenheidsprijs (€)
              </label>
              <input
                type="number"
                step="0.50"
                value={unitPrice}
                onChange={(e) => setUnitPrice(Number(e.target.value))}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-100 outline-none focus:border-amber-500"
              />
            </div>
          )}

          <div>
            <label className="text-xs font-semibold text-slate-400 block mb-1">Notities</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Aanvullende specificaties of materiaaleisen..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none focus:border-amber-500 resize-none"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-slate-400 hover:bg-slate-800 transition"
            >
              Annuleren
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 transition shadow-md"
            >
              Klus Opslaan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
