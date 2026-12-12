import type { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import type { SuitHardwareConfig, TelemetryFrame } from '../engine/biosuitPhysics';
import { downsampleTelemetry, type ReadinessGrade } from '../engine/feasibilityScorer';
import { db, handleFirestoreError, OperationType } from './firebase';

export interface SavedHardwareConfigDoc {
  id: string;
  userId: string;
  configName: string;
  bioreactorVolumeLiters: number;
  batteryCapacityWh: number;
  nanogelHealRatePerSec: number;
  membraneGrade: 'STANDARD' | 'GRAPHENE_OXIDE';
  baseSuitMassKg: number;
  createdAt: Timestamp | null;
}

export interface SavedSimulationRunDoc {
  id: string;
  userId: string;
  authorDisplayName: string;
  configName: string;
  bioreactorVolumeLiters: number;
  batteryCapacityWh: number;
  nanogelHealRatePerSec: number;
  membraneGrade: 'STANDARD' | 'GRAPHENE_OXIDE';
  baseSuitMassKg: number;
  missionDurationSeconds: number;
  chaosProbability: number;
  monteCarloRuns: number;
  survivalProbabilityPct: number;
  meanFeasibilityScore: number;
  readinessGrade: ReadinessGrade;
  dominantBottleneck: string;
  sampleTelemetry: TelemetryFrame[];
  isPublic: boolean;
  publishedAt: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

const CONFIGS_COLLECTION = 'suitHardwareConfigs';
const RUNS_COLLECTION = 'biosuitSimulationRuns';

function sanitizeDisplayName(user: User): string {
  const raw = user.displayName?.trim();
  if (raw && raw.length > 0) {
    return raw.slice(0, 80);
  }
  return 'Flight Engineer';
}

export async function saveHardwareConfig(
  user: User,
  config: SuitHardwareConfig
): Promise<string> {
  try {
    const docRef = await addDoc(collection(db, CONFIGS_COLLECTION), {
      userId: user.uid,
      configName: config.configName.trim().slice(0, 120) || 'Custom Bio-Suit',
      bioreactorVolumeLiters: Number(Math.min(20, Math.max(0.5, config.bioreactorVolumeLiters)).toFixed(2)),
      batteryCapacityWh: Math.round(Math.min(10000, Math.max(100, config.batteryCapacityWh))),
      nanogelHealRatePerSec: Number(Math.min(0.05, Math.max(0.0005, config.nanogelHealRatePerSec)).toFixed(4)),
      membraneGrade: config.membraneGrade,
      baseSuitMassKg: Number(Math.min(120, Math.max(15, config.baseSuitMassKg)).toFixed(1)),
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, CONFIGS_COLLECTION);
  }
}

export async function deleteHardwareConfig(configId: string): Promise<void> {
  const path = `${CONFIGS_COLLECTION}/${configId}`;
  try {
    await deleteDoc(doc(db, CONFIGS_COLLECTION, configId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeMyHardwareConfigs(
  uid: string,
  onData: (configs: SavedHardwareConfigDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, CONFIGS_COLLECTION),
    where('userId', '==', uid),
    limit(40)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: SavedHardwareConfigDoc[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            userId: String(data.userId),
            configName: String(data.configName),
            bioreactorVolumeLiters: Number(data.bioreactorVolumeLiters),
            batteryCapacityWh: Number(data.batteryCapacityWh),
            nanogelHealRatePerSec: Number(data.nanogelHealRatePerSec),
            membraneGrade: (data.membraneGrade === 'STANDARD' ? 'STANDARD' : 'GRAPHENE_OXIDE') as
              | 'STANDARD'
              | 'GRAPHENE_OXIDE',
            baseSuitMassKg: Number(data.baseSuitMassKg),
            createdAt: (data.createdAt as Timestamp) ?? null,
          };
        })
        .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, CONFIGS_COLLECTION);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export interface SaveSimulationRunInput {
  config: SuitHardwareConfig;
  missionDurationSeconds: number;
  chaosProbability: number;
  monteCarloRuns: number;
  survivalProbabilityPct: number;
  meanFeasibilityScore: number;
  readinessGrade: ReadinessGrade;
  dominantBottleneck: string;
  sampleTelemetry: TelemetryFrame[];
}

export async function saveSimulationRun(
  user: User,
  input: SaveSimulationRunInput
): Promise<string> {
  const compactTelemetry = downsampleTelemetry(input.sampleTelemetry, 120).map((f) => ({
    tick: f.tick,
    elapsedSeconds: f.elapsedSeconds,
    activityLevel: f.activityLevel,
    vitals: { ...f.vitals },
    resources: { ...f.resources },
    loopEfficiency: { ...f.loopEfficiency },
    aiStatus: {
      alertLevel: f.aiStatus.alertLevel,
      activeCountermeasures: [...f.aiStatus.activeCountermeasures],
    },
    activeFaults: f.activeFaults.map((ev) => ({ ...ev })),
  }));

  try {
    const docRef = await addDoc(collection(db, RUNS_COLLECTION), {
      userId: user.uid,
      authorDisplayName: sanitizeDisplayName(user),
      configName: input.config.configName.trim().slice(0, 120) || 'Custom Bio-Suit',
      bioreactorVolumeLiters: Number(Math.min(20, Math.max(0.5, input.config.bioreactorVolumeLiters)).toFixed(2)),
      batteryCapacityWh: Math.round(Math.min(10000, Math.max(100, input.config.batteryCapacityWh))),
      nanogelHealRatePerSec: Number(Math.min(0.05, Math.max(0.0005, input.config.nanogelHealRatePerSec)).toFixed(4)),
      membraneGrade: input.config.membraneGrade,
      baseSuitMassKg: Number(Math.min(120, Math.max(15, input.config.baseSuitMassKg)).toFixed(1)),
      missionDurationSeconds: Math.round(Math.min(86400, Math.max(60, input.missionDurationSeconds))),
      chaosProbability: Number(Math.min(0.25, Math.max(0, input.chaosProbability)).toFixed(4)),
      monteCarloRuns: Math.round(Math.min(200, Math.max(1, input.monteCarloRuns))),
      survivalProbabilityPct: Number(Math.min(100, Math.max(0, input.survivalProbabilityPct)).toFixed(1)),
      meanFeasibilityScore: Math.round(Math.min(100, Math.max(0, input.meanFeasibilityScore))),
      readinessGrade: input.readinessGrade,
      dominantBottleneck: (input.dominantBottleneck || 'System nominal.').slice(0, 300),
      sampleTelemetry: compactTelemetry,
      isPublic: false,
      publishedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, RUNS_COLLECTION);
  }
}

export async function toggleRunVisibility(runId: string, nextIsPublic: boolean): Promise<void> {
  const path = `${RUNS_COLLECTION}/${runId}`;
  try {
    await updateDoc(doc(db, RUNS_COLLECTION, runId), {
      isPublic: nextIsPublic,
      publishedAt: nextIsPublic ? serverTimestamp() : null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSimulationRun(runId: string): Promise<void> {
  const path = `${RUNS_COLLECTION}/${runId}`;
  try {
    await deleteDoc(doc(db, RUNS_COLLECTION, runId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function mapRunSnapshot(id: string, data: Record<string, unknown>): SavedSimulationRunDoc {
  return {
    id,
    userId: String(data.userId ?? ''),
    authorDisplayName: String(data.authorDisplayName ?? 'Flight Engineer'),
    configName: String(data.configName ?? 'Untitled Bio-Suit'),
    bioreactorVolumeLiters: Number(data.bioreactorVolumeLiters ?? 2.5),
    batteryCapacityWh: Number(data.batteryCapacityWh ?? 900),
    nanogelHealRatePerSec: Number(data.nanogelHealRatePerSec ?? 0.008),
    membraneGrade: data.membraneGrade === 'STANDARD' ? 'STANDARD' : 'GRAPHENE_OXIDE',
    baseSuitMassKg: Number(data.baseSuitMassKg ?? 35),
    missionDurationSeconds: Number(data.missionDurationSeconds ?? 14400),
    chaosProbability: Number(data.chaosProbability ?? 0.015),
    monteCarloRuns: Number(data.monteCarloRuns ?? 50),
    survivalProbabilityPct: Number(data.survivalProbabilityPct ?? 0),
    meanFeasibilityScore: Number(data.meanFeasibilityScore ?? 0),
    readinessGrade: (data.readinessGrade as ReadinessGrade) ?? 'MARGINAL',
    dominantBottleneck: String(data.dominantBottleneck ?? ''),
    sampleTelemetry: Array.isArray(data.sampleTelemetry)
      ? (data.sampleTelemetry as TelemetryFrame[])
      : [],
    isPublic: Boolean(data.isPublic),
    publishedAt: (data.publishedAt as Timestamp) ?? null,
    createdAt: (data.createdAt as Timestamp) ?? null,
    updatedAt: (data.updatedAt as Timestamp) ?? null,
  };
}

export function subscribeMyRuns(
  uid: string,
  onData: (runs: SavedSimulationRunDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, RUNS_COLLECTION),
    where('userId', '==', uid),
    limit(40)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapRunSnapshot(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, RUNS_COLLECTION);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribePublicBlueprints(
  onData: (runs: SavedSimulationRunDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, RUNS_COLLECTION),
    where('isPublic', '==', true),
    limit(40)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapRunSnapshot(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.meanFeasibilityScore - a.meanFeasibilityScore);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, RUNS_COLLECTION);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}
