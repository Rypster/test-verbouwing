import React, { useState } from 'react';
import { PlannerState, RenovationJob, Wall, Zone, Opening } from '../types';
import { getWallMetrics, calculatePolygonArea } from '../utils/geometry';
import { JobModal } from './JobModal';
import {
  ClipboardList,
  Plus,
  Euro,
  Search,
  CheckCircle2,
  Clock,
  Circle,
  Trash2,
  Edit2,
  Ruler,
  Layers,
  DoorOpen,
  AppWindow,
  X,
  FileSpreadsheet,
} from 'lucide-react';

interface GeneralTabProps {
  state: PlannerState;
  setState: React.Dispatch<React.SetStateAction<PlannerState>>;
}

export const GeneralTab: React.FC<GeneralTabProps> = ({ state, setState }) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<RenovationJob | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Calculate individual job cost
  const calculateJobCost = (job: RenovationJob): { totalCost: number; quantity: number; unitLabel: string } => {
    if (job.costModel === 'fixed') {
      return { totalCost: job.fixedPrice, quantity: 1, unitLabel: 'vast' };
    }

    let quantity = 0;
    let unitLabel = '';

    if (job.costModel === 'per_m2') {
      unitLabel = 'm²';
      // Sum net area of assigned walls & zones
      for (const itemId of job.assignedItemIds) {
        const wall = state.walls.find((w) => w.id === itemId);
        if (wall) {
          const metrics = getWallMetrics(wall, state.openings, state.scalePxPerMeter);
          quantity += metrics.netAreaM2;
        }
        const zone = state.zones.find((z) => z.id === itemId);
        if (zone) {
          quantity += calculatePolygonArea(zone.points, state.scalePxPerMeter);
        }
      }
    } else if (job.costModel === 'per_m1') {
      unitLabel = 'm1';
      for (const itemId of job.assignedItemIds) {
        const wall = state.walls.find((w) => w.id === itemId);
        if (wall) {
          const metrics = getWallMetrics(wall, state.openings, state.scalePxPerMeter);
          quantity += metrics.lengthMeters;
        }
      }
    } else if (job.costModel === 'per_piece') {
      unitLabel = 'st.';
      quantity = job.assignedItemIds.length;
    }

    const totalCost = quantity * job.unitPrice;
    return { totalCost, quantity, unitLabel };
  };

  // Grand total renovation cost calculation
  const grandTotalCost = state.jobs.reduce((sum, job) => {
    return sum + calculateJobCost(job).totalCost;
  }, 0);

  const handleSaveJob = (jobData: Omit<RenovationJob, 'id' | 'assignedItemIds'>) => {
    if (editingJob) {
      setState((prev) => ({
        ...prev,
        jobs: prev.jobs.map((j) => (j.id === editingJob.id ? { ...j, ...jobData } : j)),
      }));
    } else {
      const newJobCounter = state.jobCounter + 1;
      const newJob: RenovationJob = {
        ...jobData,
        id: `job_${newJobCounter}`,
        assignedItemIds: [],
      };
      setState((prev) => ({
        ...prev,
        jobCounter: newJobCounter,
        jobs: [...prev.jobs, newJob],
      }));
    }
    setEditingJob(null);
  };

  const handleDeleteJob = (jobId: string) => {
    setState((prev) => ({
      ...prev,
      jobs: prev.jobs.filter((j) => j.id !== jobId),
    }));
  };

  const filteredJobs = state.jobs.filter((j) => {
    if (statusFilter !== 'all' && j.status !== statusFilter) return false;
    if (
      searchQuery &&
      !j.title.toLowerCase().includes(searchQuery.toLowerCase()) &&
      !j.category.toLowerCase().includes(searchQuery.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="w-full h-[calc(100vh-4rem)] bg-slate-950 p-6 text-slate-100 overflow-y-auto">
      <JobModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingJob(null);
        }}
        onSave={handleSaveJob}
        initialJob={editingJob}
      />

      <div className="max-w-7xl mx-auto space-y-6">
        {/* Top Summary Banner */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-slate-800 border border-slate-800 rounded-3xl p-6 shadow-2xl flex flex-wrap items-center justify-between gap-6">
          <div className="space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
              Verbouw Begroting & Planning
            </span>
            <h1 className="text-2xl font-bold text-slate-100">{state.projectName}</h1>
            <p className="text-xs text-slate-400">
              Totaal overzicht van alle verbouwklussen, m² berekende oppervlaktes en materiaalkosten.
            </p>
          </div>

          <div className="flex items-center gap-4 bg-slate-950/80 border border-slate-800 px-5 py-3 rounded-2xl">
            <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Euro className="w-6 h-6" />
            </div>
            <div>
              <div className="text-xs text-slate-400 font-medium">Berekende Totale Kosten</div>
              <div className="text-2xl font-black text-amber-400">
                € {grandTotalCost.toLocaleString('nl-NL', { minimumFractionDigits: 2 })}
              </div>
            </div>
          </div>
        </div>

        {/* 2-Column Split: Left Klussen - Right Alle Items */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* LEFT: KLUSSEN (JOB MANAGEMENT) */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-5 h-5 text-amber-400" />
                <h2 className="text-lg font-bold text-slate-100">Klussenbeheer</h2>
                <span className="bg-slate-800 text-slate-300 text-xs px-2.5 py-0.5 rounded-full font-semibold border border-slate-700">
                  {state.jobs.length} Klussen
                </span>
              </div>

              <button
                onClick={() => {
                  setEditingJob(null);
                  setIsModalOpen(true);
                }}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-md transition"
              >
                <Plus className="w-4 h-4" />
                <span>Nieuwe Klus</span>
              </button>
            </div>

            {/* Filter Bar */}
            <div className="flex items-center gap-3 bg-slate-900 border border-slate-800 p-2 rounded-2xl">
              <div className="flex-1 flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-800">
                <Search className="w-4 h-4 text-slate-500" />
                <input
                  type="text"
                  placeholder="Zoek klus of categorie..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-transparent text-xs text-slate-200 outline-none"
                />
              </div>

              <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                {(['all', 'todo', 'in_progress', 'done'] as const).map((st) => (
                  <button
                    key={st}
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                      statusFilter === st
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {st === 'all'
                      ? 'Alles'
                      : st === 'todo'
                      ? 'To Do'
                      : st === 'in_progress'
                      ? 'Mee Bezig'
                      : 'Klaar'}
                  </button>
                ))}
              </div>
            </div>

            {/* Job Cards List */}
            <div className="space-y-3">
              {filteredJobs.map((job) => {
                const { totalCost, quantity, unitLabel } = calculateJobCost(job);

                return (
                  <div
                    key={job.id}
                    className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 shadow-lg hover:border-slate-700 transition space-y-3"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div
                          className="w-3.5 h-3.5 rounded-full mt-1 shrink-0"
                          style={{ backgroundColor: job.color }}
                        />
                        <div>
                          <h3 className="font-bold text-sm text-slate-100">{job.title}</h3>
                          <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-400">
                            <span className="font-medium text-slate-300">{job.category}</span>
                            <span>•</span>
                            <span className="capitalize">
                              {job.costModel === 'fixed'
                                ? 'Vaste prijs'
                                : `€ ${job.unitPrice.toFixed(2)} / ${unitLabel}`}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="text-base font-black text-amber-400">
                          € {totalCost.toLocaleString('nl-NL', { minimumFractionDigits: 2 })}
                        </div>
                        {job.costModel !== 'fixed' && (
                          <div className="text-[11px] text-slate-400">
                            {quantity.toFixed(2).replace('.', ',')} {unitLabel}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Assigned Elements Badges */}
                    {job.assignedItemIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {job.assignedItemIds.map((itemId) => {
                          const wall = state.walls.find((w) => w.id === itemId);
                          const zone = state.zones.find((z) => z.id === itemId);
                          const opening = state.openings.find((o) => o.id === itemId);
                          const label = wall?.label || zone?.label || opening?.label || itemId;

                          return (
                            <span
                              key={itemId}
                              className="inline-flex items-center gap-1 bg-slate-950 text-slate-300 text-[11px] px-2 py-0.5 rounded-md border border-slate-800 font-medium"
                            >
                              <span>{label}</span>
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {/* Footer Actions */}
                    <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs">
                      {/* Status Selector */}
                      <select
                        value={job.status}
                        onChange={(e) => {
                          const val = e.target.value as any;
                          setState((prev) => ({
                            ...prev,
                            jobs: prev.jobs.map((j) => (j.id === job.id ? { ...j, status: val } : j)),
                          }));
                        }}
                        className="bg-slate-950 text-slate-300 border border-slate-800 rounded-lg px-2 py-1 outline-none text-xs"
                      >
                        <option value="todo">To Do</option>
                        <option value="in_progress">Mee Bezig</option>
                        <option value="done">Afgerond</option>
                      </select>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            setEditingJob(job);
                            setIsModalOpen(true);
                          }}
                          className="p-1.5 text-slate-400 hover:text-amber-400 hover:bg-slate-800 rounded-lg transition"
                          title="Klus bewerken"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteJob(job.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition"
                          title="Klus verwijderen"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* RIGHT: ALLE ITEMS (INVENTORY) */}
          <div className="lg:col-span-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-sky-400" />
                <h2 className="text-lg font-bold text-slate-100">Alle Plattegrond Items</h2>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow-xl space-y-4">
              {/* Category: Rooms / Zones */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-sky-400 mb-2 flex items-center justify-between">
                  <span>Ruimtes ({state.zones.length})</span>
                </h3>
                <div className="space-y-1.5">
                  {state.zones.map((zone) => {
                    const areaM2 = calculatePolygonArea(zone.points, state.scalePxPerMeter);
                    return (
                      <div
                        key={zone.id}
                        className="flex items-center justify-between bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: zone.color }}
                          />
                          <span className="font-semibold text-slate-200">{zone.label}</span>
                        </div>
                        <span className="font-bold text-sky-400">{areaM2} m²</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Category: Walls */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400 mb-2 flex items-center justify-between">
                  <span>Muren ({state.walls.length})</span>
                </h3>
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {state.walls.map((wall) => {
                    const metrics = getWallMetrics(wall, state.openings, state.scalePxPerMeter);
                    return (
                      <div
                        key={wall.id}
                        className="flex items-center justify-between bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-slate-200">{wall.label}</div>
                          <div className="text-[10px] text-slate-400">{wall.type}</div>
                        </div>
                        <div className="text-right">
                          <div className="font-bold text-amber-400">
                            {metrics.lengthMeters.toFixed(2).replace('.', ',')} m1
                          </div>
                          <div className="text-[10px] text-emerald-400">
                            {metrics.netAreaM2.toFixed(2).replace('.', ',')} m² netto
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Category: Openings */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-teal-400 mb-2">
                  Ramen & Deuren ({state.openings.length})
                </h3>
                <div className="space-y-1.5">
                  {state.openings.map((opening) => (
                    <div
                      key={opening.id}
                      className="flex items-center justify-between bg-slate-950 p-2.5 rounded-xl border border-slate-800 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        {opening.type === 'Door' ? (
                          <DoorOpen className="w-3.5 h-3.5 text-teal-400" />
                        ) : (
                          <AppWindow className="w-3.5 h-3.5 text-teal-400" />
                        )}
                        <span className="font-semibold text-slate-200">{opening.label}</span>
                      </div>
                      <span className="font-medium text-slate-400">
                        {opening.widthMeters}m x {opening.heightMeters}m
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
