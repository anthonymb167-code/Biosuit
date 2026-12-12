import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  SUIT_PRESETS,
  type SuitHardwareConfig,
  type TelemetryFrame,
} from './engine/biosuitPhysics';
import {
  createSeededRng,
  downsampleTelemetry,
  evaluateFeasibility,
  runMissionSimulation,
  type FeasibilityReport,
} from './engine/feasibilityScorer';
import { auth, googleProvider } from './lib/firebase';
import {
  deleteHardwareConfig,
  deleteSimulationRun,
  saveHardwareConfig,
  saveSimulationRun,
  subscribeMyHardwareConfigs,
  subscribeMyRuns,
  subscribePublicBlueprints,
  toggleRunVisibility,
  type SavedHardwareConfigDoc,
  type SavedSimulationRunDoc,
} from './lib/firestoreVault';
import { ABComparisonLab } from './components/ABComparisonLab';
import { BiosuitDashboard, type SimulationSummaryView } from './components/BiosuitDashboard';
import { BlueprintVault } from './components/BlueprintVault';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LiveHardwareMonitor } from './components/LiveHardwareMonitor';
import { SimulationConfigSidebar } from './components/SimulationConfigSidebar';
import { TopBar, type WorkspaceTab } from './components/TopBar';

interface TwinRunResult {
  config: SuitHardwareConfig;
  summary: SimulationSummaryView;
  sampleReport: FeasibilityReport;
  telemetry: TelemetryFrame[];
}

function buildInitialSimulation(): TwinRunResult {
  const cfg = { ...SUIT_PRESETS.lightweightAgile };
  const durationSeconds = 14400;
  const chaosProbability = 0.015;
  const rawTelemetry = runMissionSimulation(
    durationSeconds,
    10,
    chaosProbability,
    cfg,
    createSeededRng(42)
  );
  const report = evaluateFeasibility(rawTelemetry, durationSeconds);
  return {
    config: cfg,
    summary: {
      totalRuns: 1,
      missionDurationSeconds: durationSeconds,
      chaosProbability,
      missionSurvivalProbabilityPct: report.survivalRatePct >= 99 ? 100 : report.survivalRatePct,
      meanFeasibilityScore: report.overallScore,
      readinessGrade: report.readinessGrade,
      dominantBottleneck: report.bottleneckDiagnosis,
    },
    sampleReport: report,
    telemetry: downsampleTelemetry(rawTelemetry, 120),
  };
}

function BioSuitFoundryApp() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('twin');

  // Firebase Auth & Vault state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [myConfigs, setMyConfigs] = useState<SavedHardwareConfigDoc[]>([]);
  const [myRuns, setMyRuns] = useState<SavedSimulationRunDoc[]>([]);
  const [publicBlueprints, setPublicBlueprints] = useState<SavedSimulationRunDoc[]>([]);

  // Phase 1 Digital Twin state
  const [config, setConfig] = useState<SuitHardwareConfig>({ ...SUIT_PRESETS.lightweightAgile });
  const [durationHours, setDurationHours] = useState(4);
  const [chaosProbability, setChaosProbability] = useState(0.015);
  const [monteCarloRuns, setMonteCarloRuns] = useState(50);
  const [isRunning, setIsRunning] = useState(false);

  const [simResult, setSimResult] = useState<TwinRunResult>(() => buildInitialSimulation());
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [isSavingRun, setIsSavingRun] = useState(false);
  const [savedRunId, setSavedRunId] = useState<string | null>(null);
  const [savedIsPublic, setSavedIsPublic] = useState(false);
  const [isUpdatingVisibility, setIsUpdatingVisibility] = useState(false);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    const unsubPublic = subscribePublicBlueprints((runs) => {
      setPublicBlueprints(runs);
    });
    return () => {
      unsubAuth();
      unsubPublic();
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setMyConfigs([]);
      setMyRuns([]);
      return;
    }
    const unsubConfigs = subscribeMyHardwareConfigs(user.uid, setMyConfigs);
    const unsubRuns = subscribeMyRuns(user.uid, setMyRuns);
    return () => {
      unsubConfigs();
      unsubRuns();
    };
  }, [user]);

  const handleSignIn = async () => {
    setAuthNotice(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign in was cancelled.';
      setAuthNotice(msg);
    }
  };

  const handleSignOut = async () => {
    setAuthNotice(null);
    await signOut(auth);
  };

  const runDigitalTwin = useCallback(
    async (
      targetConfig: SuitHardwareConfig = config,
      targetDurationHours: number = durationHours,
      targetChaos: number = chaosProbability,
      targetRuns: number = monteCarloRuns
    ) => {
      setIsRunning(true);
      setSavedRunId(null);
      setSavedIsPublic(false);

      const durationSeconds = targetDurationHours * 3600;
      try {
        const res = await fetch('/api/simulate/biosuit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            durationSeconds,
            dtSeconds: 10,
            chaosProbability: targetChaos,
            monteCarloRuns: targetRuns,
            config: targetConfig,
            seed: 42,
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as {
          config: SuitHardwareConfig;
          summary: SimulationSummaryView;
          sampleRunReport: FeasibilityReport;
          sampleTelemetry: TelemetryFrame[];
        };
        setSimResult({
          config: data.config,
          summary: data.summary,
          sampleReport: data.sampleRunReport,
          telemetry: data.sampleTelemetry,
        });
      } catch {
        const rawTelemetry = runMissionSimulation(
          durationSeconds,
          10,
          targetChaos,
          targetConfig,
          createSeededRng(42)
        );
        const report = evaluateFeasibility(rawTelemetry, durationSeconds);
        setSimResult({
          config: targetConfig,
          summary: {
            totalRuns: 1,
            missionDurationSeconds: durationSeconds,
            chaosProbability: targetChaos,
            missionSurvivalProbabilityPct: report.survivalRatePct >= 99 ? 100 : report.survivalRatePct,
            meanFeasibilityScore: report.overallScore,
            readinessGrade: report.readinessGrade,
            dominantBottleneck: report.bottleneckDiagnosis,
          },
          sampleReport: report,
          telemetry: downsampleTelemetry(rawTelemetry, 120),
        });
      } finally {
        setIsRunning(false);
      }
    },
    [config, durationHours, chaosProbability, monteCarloRuns]
  );

  useEffect(() => {
    void runDigitalTwin(SUIT_PRESETS.lightweightAgile, 4, 0.015, 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveConfig = async () => {
    if (!user) return;
    setIsSavingConfig(true);
    try {
      await saveHardwareConfig(user, config);
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleSaveRun = async () => {
    if (!user) return;
    setIsSavingRun(true);
    try {
      const id = await saveSimulationRun(user, {
        config: simResult.config,
        missionDurationSeconds: simResult.summary.missionDurationSeconds,
        chaosProbability: simResult.summary.chaosProbability,
        monteCarloRuns: simResult.summary.totalRuns,
        survivalProbabilityPct: simResult.summary.missionSurvivalProbabilityPct,
        meanFeasibilityScore: simResult.summary.meanFeasibilityScore,
        readinessGrade: simResult.summary.readinessGrade,
        dominantBottleneck: simResult.summary.dominantBottleneck,
        sampleTelemetry: simResult.telemetry,
      });
      setSavedRunId(id);
      setSavedIsPublic(false);
    } finally {
      setIsSavingRun(false);
    }
  };

  const handleTogglePublish = async (runId: string, nextState: boolean) => {
    setIsUpdatingVisibility(true);
    try {
      await toggleRunVisibility(runId, nextState);
      if (savedRunId === runId) {
        setSavedIsPublic(nextState);
      }
    } finally {
      setIsUpdatingVisibility(false);
    }
  };

  const handleLoadConfigInTwin = (nextConfig: SuitHardwareConfig) => {
    setConfig(nextConfig);
    setActiveTab('twin');
    void runDigitalTwin(nextConfig, durationHours, chaosProbability, monteCarloRuns);
  };

  const handleLoadRunInTwin = (run: SavedSimulationRunDoc) => {
    const cfg: SuitHardwareConfig = {
      configName: run.configName,
      bioreactorVolumeLiters: run.bioreactorVolumeLiters,
      batteryCapacityWh: run.batteryCapacityWh,
      nanogelHealRatePerSec: run.nanogelHealRatePerSec,
      membraneGrade: run.membraneGrade,
      baseSuitMassKg: run.baseSuitMassKg,
    };
    const report = evaluateFeasibility(run.sampleTelemetry, run.missionDurationSeconds);
    setConfig(cfg);
    setDurationHours(Math.max(1, Math.round(run.missionDurationSeconds / 3600)));
    setChaosProbability(run.chaosProbability);
    setMonteCarloRuns(run.monteCarloRuns);
    setSimResult({
      config: cfg,
      summary: {
        totalRuns: run.monteCarloRuns,
        missionDurationSeconds: run.missionDurationSeconds,
        chaosProbability: run.chaosProbability,
        missionSurvivalProbabilityPct: run.survivalProbabilityPct,
        meanFeasibilityScore: run.meanFeasibilityScore,
        readinessGrade: run.readinessGrade,
        dominantBottleneck: run.dominantBottleneck,
      },
      sampleReport: report,
      telemetry: run.sampleTelemetry,
    });
    setSavedRunId(user && run.userId === user.uid ? run.id : null);
    setSavedIsPublic(run.isPublic);
    setActiveTab('twin');
  };

  return (
    <div className="min-h-screen bg-[#07090E] text-slate-100">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        user={user}
        authReady={authReady}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
      />

      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6">
        {authNotice && (
          <div className="mb-4 px-4 py-2.5 rounded-md bg-amber-950/50 border border-amber-800/70 text-xs font-mono text-amber-200 flex items-center justify-between gap-4">
            <span>{authNotice}</span>
            <button
              type="button"
              onClick={() => setAuthNotice(null)}
              className="text-amber-300 hover:text-amber-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'twin' && (
          <div className="grid grid-cols-1 xl:grid-cols-[320px_1fr] gap-6 items-start">
            <SimulationConfigSidebar
              config={config}
              onChangeConfig={setConfig}
              durationHours={durationHours}
              onChangeDurationHours={setDurationHours}
              chaosProbability={chaosProbability}
              onChangeChaosProbability={setChaosProbability}
              monteCarloRuns={monteCarloRuns}
              onChangeMonteCarloRuns={setMonteCarloRuns}
              isRunning={isRunning}
              onRunSimulation={() => void runDigitalTwin()}
              canSaveConfig={Boolean(user)}
              isSavingConfig={isSavingConfig}
              onSaveConfig={() => void handleSaveConfig()}
            />

            <BiosuitDashboard
              config={simResult.config}
              summary={simResult.summary}
              sampleReport={simResult.sampleReport}
              telemetry={simResult.telemetry}
              isSavingRun={isSavingRun}
              savedRunId={savedRunId}
              savedIsPublic={savedIsPublic}
              isUpdatingVisibility={isUpdatingVisibility}
              canSaveToVault={Boolean(user)}
              onSaveRunToVault={() => void handleSaveRun()}
              onTogglePublish={handleTogglePublish}
              onRequireSignIn={() => void handleSignIn()}
            />
          </div>
        )}

        {activeTab === 'compare' && <ABComparisonLab />}

        {activeTab === 'hardware' && <LiveHardwareMonitor />}

        {activeTab === 'vault' && (
          <BlueprintVault
            user={user}
            onSignIn={() => void handleSignIn()}
            myConfigs={myConfigs}
            myRuns={myRuns}
            publicBlueprints={publicBlueprints}
            onLoadConfigInTwin={handleLoadConfigInTwin}
            onLoadRunInTwin={handleLoadRunInTwin}
            onDeleteConfig={deleteHardwareConfig}
            onDeleteRun={deleteSimulationRun}
            onTogglePublish={handleTogglePublish}
          />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BioSuitFoundryApp />
    </ErrorBoundary>
  );
}
