import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FileBarChart2,
} from 'lucide-react';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  ActivityCompliance,
  AnnualReport,
  DistrictActivity,
  DistrictDeadlines,
  EducationLevel,
  MonthlyReport,
  ParteMensualReport,
  School,
  UserProfile,
} from '../types/sace';
import {
  buildDeadlineLinkedColumns,
  evaluateDeadlineColumnForSchool,
} from '../utils/deadlineCompliance';
import {
  DEFAULT_YEAR,
  MONTHS,
  buildActivityDueDateTime,
  formatDueDateTime,
  getActivityDeadlineInfo,
  getParcialLabel,
  getSchoolLevelLabel,
  getTodayIsoDate,
} from '../utils/saceCalculations';
import { ActivityComplianceDirector } from './ActivityComplianceDirector';
import { BasicaAnnualEditor } from './BasicaAnnualEditor';
import { MediaAnnualEditor } from './MediaAnnualEditor';
import { MovimientosSaceEditor } from './MovimientosSaceEditor';
import { ParteMensualEditor } from './ParteMensualEditor';
import { PrebasicaAnnualEditor } from './PrebasicaAnnualEditor';
import { ReportHistoryDirector } from './ReportHistoryDirector';
import { StatisticalDeadlineAlert } from './StatisticalDeadlineAlert';
import { StatusText } from './StatusText';
import { UpcomingDeadlinesSection } from './UpcomingDeadlinesSection';

export type DirectorSection =
  | 'overview'
  | 'parteMensual'
  | 'monthly'
  | 'annual'
  | 'history'
  | 'activities';

interface DirectorDashboardProps {
  profile: UserProfile;
  school: School;
  activeSection: DirectorSection;
  onSectionChange: (section: DirectorSection) => void;
}

const LEVEL_DISPLAY_ORDER: Record<EducationLevel, number> = {
  prebasica: 0,
  basica: 1,
  media: 2,
};

const SCHOOL_MONTHS = MONTHS.filter((m) => m.value >= 2 && m.value <= 11);

function clampSchoolMonth(month: number): number {
  if (month < 2) return 2;
  if (month > 11) return 11;
  return month;
}

export function DirectorDashboard({
  profile,
  school,
  activeSection,
  onSectionChange,
}: DirectorDashboardProps) {
  const availableLevels = useMemo(() => {
    const raw: EducationLevel[] =
      school.levels.length > 0 ? school.levels : ['basica'];
    return [...raw].sort(
      (a, b) => (LEVEL_DISPLAY_ORDER[a] ?? 99) - (LEVEL_DISPLAY_ORDER[b] ?? 99)
    );
  }, [school.levels]);
  const [year, setYear] = useState(DEFAULT_YEAR);
  const [selectedLevel, setSelectedLevel] = useState<EducationLevel>(availableLevels[0]);
  const [selectedMonth, setSelectedMonth] = useState<number>(() =>
    clampSchoolMonth(new Date().getMonth() + 1)
  );
  const [allParteMensualReports, setAllParteMensualReports] = useState<ParteMensualReport[]>([]);
  const [allMonthlyReports, setAllMonthlyReports] = useState<MonthlyReport[]>([]);
  const [allAnnualReports, setAllAnnualReports] = useState<AnnualReport[]>([]);
  const [allActivities, setAllActivities] = useState<DistrictActivity[]>([]);
  const [allActivityCompliances, setAllActivityCompliances] = useState<ActivityCompliance[]>([]);
  const [districtDeadlines, setDistrictDeadlines] = useState<DistrictDeadlines | null>(null);
  const [loadedFlags, setLoadedFlags] = useState({
    parte: false,
    monthly: false,
    annual: false,
  });

  useEffect(() => {
    if (!availableLevels.includes(selectedLevel)) {
      setSelectedLevel(availableLevels[0]);
    }
  }, [availableLevels, selectedLevel]);

  useEffect(() => {
    setLoadedFlags({ parte: false, monthly: false, annual: false });

    const pQuery = query(
      collection(db, 'parteMensualReports'),
      where('directorUid', '==', profile.uid)
    );
    const unsubP = onSnapshot(
      pQuery,
      (snap) => {
        setAllParteMensualReports(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ParteMensualReport, 'id'>) }))
        );
        setLoadedFlags((prev) => (prev.parte ? prev : { ...prev, parte: true }));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'parteMensualReports')
    );

    const mQuery = query(
      collection(db, 'monthlyReports'),
      where('directorUid', '==', profile.uid)
    );
    const unsubM = onSnapshot(
      mQuery,
      (snap) => {
        setAllMonthlyReports(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MonthlyReport, 'id'>) }))
        );
        setLoadedFlags((prev) => (prev.monthly ? prev : { ...prev, monthly: true }));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'monthlyReports')
    );

    const aQuery = query(
      collection(db, 'annualReports'),
      where('directorUid', '==', profile.uid)
    );
    const unsubA = onSnapshot(
      aQuery,
      (snap) => {
        setAllAnnualReports(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AnnualReport, 'id'>) }))
        );
        setLoadedFlags((prev) => (prev.annual ? prev : { ...prev, annual: true }));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'annualReports')
    );

    const actQuery = query(
      collection(db, 'activities'),
      where('assignedDirectorUids', 'array-contains', profile.uid)
    );
    const unsubAct = onSnapshot(
      actQuery,
      (snap) => {
        setAllActivities(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<DistrictActivity, 'id'>) }))
            .filter((a) => a.active !== false)
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'activities')
    );

    const compQuery = query(
      collection(db, 'activityCompliances'),
      where('directorUid', '==', profile.uid)
    );
    const unsubComp = onSnapshot(
      compQuery,
      (snap) => {
        setAllActivityCompliances(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityCompliance, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'activityCompliances')
    );

    return () => {
      unsubP();
      unsubM();
      unsubA();
      unsubAct();
      unsubComp();
    };
  }, [profile.uid]);

  useEffect(() => {
    const deadlinesDocId = `deadlines_${year}`;
    const unsubDeadlines = onSnapshot(
      doc(db, 'districtConfig', deadlinesDocId),
      (snap) => {
        if (snap.exists()) {
          setDistrictDeadlines({
            id: snap.id,
            ...(snap.data() as Omit<DistrictDeadlines, 'id'>),
          });
        } else {
          setDistrictDeadlines(null);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `districtConfig/${deadlinesDocId}`)
    );

    return () => unsubDeadlines();
  }, [year]);

  const parteMensualReports = useMemo(
    () => allParteMensualReports.filter((r) => r.year === year),
    [allParteMensualReports, year]
  );
  const monthlyReports = useMemo(
    () => allMonthlyReports.filter((r) => r.year === year),
    [allMonthlyReports, year]
  );
  const annualReports = useMemo(
    () => allAnnualReports.filter((r) => r.year === year),
    [allAnnualReports, year]
  );
  const activities = useMemo(
    () => allActivities.filter((a) => a.year === year),
    [allActivities, year]
  );
  const activityCompliances = useMemo(
    () => allActivityCompliances.filter((c) => c.year === year),
    [allActivityCompliances, year]
  );

  const currentParteMensualReport = useMemo(
    () =>
      parteMensualReports.find(
        (r) => r.month === selectedMonth && r.level === selectedLevel
      ) ?? null,
    [parteMensualReports, selectedMonth, selectedLevel]
  );

  const currentMonthlyReport = useMemo(
    () =>
      monthlyReports.find(
        (r) => r.month === selectedMonth && r.level === selectedLevel
      ) ?? null,
    [monthlyReports, selectedMonth, selectedLevel]
  );

  const currentAnnualReport = useMemo(
    () => annualReports.find((r) => r.level === selectedLevel) ?? null,
    [annualReports, selectedLevel]
  );

  const pendingActivities = useMemo(() => {
    const todayIso = getTodayIsoDate();
    const completedSet = new Set(
      activityCompliances
        .filter((c) => c.schoolId === school.id && c.completed)
        .map((c) => c.activityId)
    );
    return activities
      .filter((a) => a.targetSchoolIds.includes(school.id) && !completedSet.has(a.id))
      .map((a) => ({
        activity: a,
        deadline: getActivityDeadlineInfo(a.dueDate, false, todayIso, a.dueTime),
      }))
      .sort((a, b) =>
        buildActivityDueDateTime(a.activity.dueDate, a.activity.dueTime).localeCompare(
          buildActivityDueDateTime(b.activity.dueDate, b.activity.dueTime)
        )
      );
  }, [activities, activityCompliances, school.id]);

  const schoolStatusSummary = useMemo(() => {
    const nowDate = new Date();
    const nowLocalIso = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(nowDate.getDate()).padStart(2, '0')}T${String(nowDate.getHours()).padStart(
      2,
      '0'
    )}:${String(nowDate.getMinutes()).padStart(2, '0')}`;

    const deadlineColumns = buildDeadlineLinkedColumns(year, districtDeadlines, [school]);
    const coveredKeys = new Set<string>();
    const pendingReports: {
      section: 'parteMensual' | 'monthly' | 'annual';
      month?: number;
      level?: EducationLevel;
      isOverdue: boolean;
    }[] = [];
    let awaitingReviewCount = 0;

    for (const col of deadlineColumns) {
      const evalRes = evaluateDeadlineColumnForSchool(
        col,
        school,
        parteMensualReports,
        monthlyReports,
        annualReports
      );

      for (const lvl of evalRes.levels) {
        coveredKeys.add(`${col.kind}_${col.month ?? 0}_${lvl.level}`);
      }

      const unsentLevels = evalRes.levels.filter(
        (l) => l.status === 'missing' || l.status === 'draft' || l.status === 'returned'
      );

      if (unsentLevels.length > 0) {
        const dueDateTime = buildActivityDueDateTime(col.dueDate, col.dueTime);
        pendingReports.push({
          section:
            col.kind === 'parteMensual'
              ? 'parteMensual'
              : col.kind === 'monthly'
              ? 'monthly'
              : 'annual',
          month: col.month,
          level: unsentLevels[0].level,
          isOverdue: dueDateTime < nowLocalIso,
        });
      } else if (!evalRes.completed && evalRes.submittedCount > 0) {
        awaitingReviewCount++;
      }
    }

    for (const rep of parteMensualReports) {
      const key = `parteMensual_${rep.month}_${rep.level}`;
      if (!coveredKeys.has(key) && (rep.status === 'returned' || rep.status === 'draft')) {
        coveredKeys.add(key);
        pendingReports.push({
          section: 'parteMensual',
          month: rep.month,
          level: rep.level,
          isOverdue: rep.status === 'returned',
        });
      }
    }

    for (const rep of monthlyReports) {
      const key = `monthly_${rep.month}_${rep.level}`;
      if (!coveredKeys.has(key) && (rep.status === 'returned' || rep.status === 'draft')) {
        coveredKeys.add(key);
        pendingReports.push({
          section: 'monthly',
          month: rep.month,
          level: rep.level,
          isOverdue: rep.status === 'returned',
        });
      }
    }

    for (const rep of annualReports) {
      const key = `annual_0_${rep.level}`;
      if (!coveredKeys.has(key) && (rep.status === 'returned' || rep.status === 'draft')) {
        coveredKeys.add(key);
        pendingReports.push({
          section: 'annual',
          level: rep.level,
          isOverdue: rep.status === 'returned',
        });
      }
    }

    const hasOverdueReports = pendingReports.some((r) => r.isOverdue);
    const hasOverdueActivities = pendingActivities.some((a) => a.deadline.state === 'overdue');

    return {
      isLoaded: loadedFlags.parte && loadedFlags.monthly && loadedFlags.annual,
      pendingReports,
      pendingActivitiesCount: pendingActivities.length,
      awaitingReviewCount,
      hasAnyPending: pendingReports.length > 0 || pendingActivities.length > 0,
      hasOverdue: hasOverdueReports || hasOverdueActivities,
      hasOverdueReports,
      hasOverdueActivities,
    };
  }, [
    year,
    districtDeadlines,
    school,
    parteMensualReports,
    monthlyReports,
    annualReports,
    pendingActivities,
    loadedFlags,
  ]);

  return (
    <div className="space-y-6">
      {/* Year & School Compliance Status Bar */}
      <div className="bg-white border border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2.5 text-xs min-w-0">
          {!schoolStatusSummary.isLoaded ? (
            <span className="inline-flex items-center gap-1.5 text-slate-500">
              <Clock className="w-4 h-4 shrink-0" />
              <span>Verificando estado de reportes y actividades...</span>
            </span>
          ) : schoolStatusSummary.hasAnyPending ? (
            <>
              <span
                className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap ${
                  schoolStatusSummary.hasOverdue ? 'text-red-700' : 'text-amber-700'
                }`}
              >
                {schoolStatusSummary.hasOverdue ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : (
                  <Clock className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {schoolStatusSummary.hasOverdue
                    ? 'Pendientes vencidos:'
                    : 'Pendientes de envío:'}
                </span>
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {schoolStatusSummary.pendingReports.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const first = schoolStatusSummary.pendingReports[0];
                      if (first.month) {
                        setSelectedMonth(clampSchoolMonth(first.month));
                      }
                      if (first.level && availableLevels.includes(first.level)) {
                        setSelectedLevel(first.level);
                      }
                      onSectionChange(first.section);
                    }}
                    className={`font-medium hover:underline cursor-pointer ${
                      schoolStatusSummary.hasOverdueReports
                        ? 'text-red-800'
                        : 'text-amber-900'
                    }`}
                  >
                    {schoolStatusSummary.pendingReports.length}{' '}
                    {schoolStatusSummary.pendingReports.length === 1
                      ? 'reporte por enviar'
                      : 'reportes por enviar'}
                  </button>
                )}
                {schoolStatusSummary.pendingReports.length > 0 &&
                  schoolStatusSummary.pendingActivitiesCount > 0 && (
                    <span className="text-slate-400" aria-hidden="true">
                      ·
                    </span>
                  )}
                {schoolStatusSummary.pendingActivitiesCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onSectionChange('activities')}
                    className={`font-medium hover:underline cursor-pointer ${
                      schoolStatusSummary.hasOverdueActivities
                        ? 'text-red-800'
                        : 'text-amber-900'
                    }`}
                  >
                    {schoolStatusSummary.pendingActivitiesCount}{' '}
                    {schoolStatusSummary.pendingActivitiesCount === 1
                      ? 'actividad pendiente de evidencia'
                      : 'actividades pendientes de evidencias'}
                  </button>
                )}
              </div>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Centro al día · Sin reportes ni actividades pendientes
                {schoolStatusSummary.awaitingReviewCount > 0
                  ? ` (${schoolStatusSummary.awaitingReviewCount} en revisión distrital)`
                  : ''}
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label htmlFor="director-year-select" className="text-xs text-slate-600">
            Año Lectivo:
          </label>
          <select
            id="director-year-select"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 bg-white"
          >
            {[2025, 2026, 2027].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      <StatisticalDeadlineAlert
        year={year}
        school={school}
        deadlines={districtDeadlines}
        parteMensualReports={parteMensualReports}
        monthlyReports={monthlyReports}
        annualReports={annualReports}
        activities={activities}
        compliances={activityCompliances}
        onNavigate={(target) => {
          if (target.month) {
            setSelectedMonth(target.month);
          }
          if (target.level && availableLevels.includes(target.level)) {
            setSelectedLevel(target.level);
          }
          onSectionChange(target.section);
        }}
      />

      {(activeSection === 'parteMensual' ||
        activeSection === 'monthly' ||
        activeSection === 'annual') && (
        <div className="bg-white border border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100">
            {availableLevels.map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setSelectedLevel(lvl)}
                className={`px-3 py-1 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  selectedLevel === lvl
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {getSchoolLevelLabel(lvl, school)}
              </button>
            ))}
          </div>

          {(activeSection === 'monthly' || activeSection === 'parteMensual') && (
            <div className="flex items-center gap-1.5">
              <label className="text-xs text-slate-600">Mes:</label>
              <select
                value={clampSchoolMonth(selectedMonth)}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                className="px-2.5 py-1.5 text-xs border border-slate-300 bg-white"
              >
                {SCHOOL_MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {activeSection === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 p-5 space-y-1">
              <p className="text-xs text-slate-500">Niveles habilitados</p>
              <p className="font-display text-lg font-bold text-slate-900">
                {availableLevels.map((l) => getSchoolLevelLabel(l, school)).join(' · ')}
              </p>
            </div>
            <div className="bg-white border border-slate-200 p-5 space-y-1">
              <p className="text-xs text-slate-500">Parte Mensual ({year})</p>
              <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {
                  parteMensualReports.filter(
                    (r) => r.status === 'approved' || r.status === 'submitted'
                  ).length
                }
                <span className="text-sm font-normal text-slate-500"> enviados/aprobados</span>
              </p>
            </div>
            <div className="bg-white border border-slate-200 p-5 space-y-1">
              <p className="text-xs text-slate-500">Movimientos-SACE ({year})</p>
              <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {monthlyReports.filter((r) => r.status === 'approved' || r.status === 'submitted').length}
                <span className="text-sm font-normal text-slate-500"> enviados/aprobados</span>
              </p>
            </div>
            <div className="bg-white border border-slate-200 p-5 space-y-1">
              <p className="text-xs text-slate-500">Cuadros Anuales ({year})</p>
              <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {annualReports.filter((r) => r.status === 'approved' || r.status === 'submitted').length}{' '}
                <span className="text-sm font-normal text-slate-500">
                  de {availableLevels.length} niveles
                </span>
              </p>
            </div>
          </div>

          <UpcomingDeadlinesSection
            year={year}
            school={school}
            deadlines={districtDeadlines}
            parteMensualReports={parteMensualReports}
            monthlyReports={monthlyReports}
            onNavigate={(target) => {
              setSelectedMonth(target.month);
              if (availableLevels.includes(target.level)) {
                setSelectedLevel(target.level);
              }
              onSectionChange(target.section);
            }}
          />

          {/* Pending Activities Quick Overview */}
          <div className="bg-white border border-slate-200">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
              <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-blue-700" />
                Actividades y Evidencias Pendientes ({year})
              </h2>
              <button
                type="button"
                onClick={() => onSectionChange('activities')}
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
              >
                Ver tablero de cumplimiento ({pendingActivities.length} pend.)
              </button>
            </div>
            {pendingActivities.length === 0 ? (
              <div className="px-5 py-4 text-xs text-slate-600">
                {activities.length === 0
                  ? 'No hay actividades asignadas a tu centro en este año lectivo.'
                  : 'No tienes actividades pendientes de evidencia en WhatsApp.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {pendingActivities.slice(0, 4).map(({ activity, deadline }) => (
                  <div
                    key={activity.id}
                    className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-xs font-semibold text-slate-900">{activity.title}</p>
                      <p className="text-[11px] text-slate-500">
                        {getParcialLabel(activity.parcial)} · Fecha máxima:{' '}
                        <span className="font-mono">
                          {formatDueDateTime(activity.dueDate, activity.dueTime)}
                        </span>
                      </p>
                    </div>
                    <span
                      className={`text-xs font-medium whitespace-nowrap ${
                        deadline.state === 'overdue'
                          ? 'text-red-700'
                          : deadline.state === 'due_soon'
                          ? 'text-amber-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {deadline.label}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Parte Mensual status table */}
            <div className="bg-white border border-slate-200">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-blue-700" />
                  Estado de Parte Mensual ({year})
                </h2>
                <button
                  type="button"
                  onClick={() => onSectionChange('parteMensual')}
                  className="text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                >
                  Ir a Parte Mensual
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200">
                      <th className="px-4 py-2 text-left font-semibold text-slate-700">Mes</th>
                      {availableLevels.map((lvl) => (
                        <th key={lvl} className="px-4 py-2 text-left font-semibold text-slate-700">
                          {getSchoolLevelLabel(lvl, school)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {MONTHS.map((m) => (
                      <tr key={m.value} className="hover:bg-slate-50">
                        <td className="px-4 py-2 font-medium text-slate-900">{m.label}</td>
                        {availableLevels.map((lvl) => {
                          const rep = parteMensualReports.find(
                            (r) => r.month === m.value && r.level === lvl
                          );
                          return (
                            <td key={lvl} className="px-4 py-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedLevel(lvl);
                                  setSelectedMonth(m.value);
                                  onSectionChange('parteMensual');
                                }}
                                className="text-left hover:underline cursor-pointer"
                              >
                                {rep ? (
                                  <StatusText status={rep.status} />
                                ) : (
                                  <span className="text-slate-400">Sin iniciar</span>
                                )}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Movimientos-SACE status table */}
            <div className="bg-white border border-slate-200">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-blue-700" />
                  Estado de Movimientos-SACE Mensuales ({year})
                </h2>
                <button
                  type="button"
                  onClick={() => onSectionChange('monthly')}
                  className="text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                >
                  Ir a captura mensual
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200">
                      <th className="px-4 py-2 text-left font-semibold text-slate-700">Mes</th>
                      {availableLevels.map((lvl) => (
                        <th key={lvl} className="px-4 py-2 text-left font-semibold text-slate-700">
                          {getSchoolLevelLabel(lvl, school)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {MONTHS.map((m) => (
                      <tr key={m.value} className="hover:bg-slate-50">
                        <td className="px-4 py-2 font-medium text-slate-900">{m.label}</td>
                        {availableLevels.map((lvl) => {
                          const rep = monthlyReports.find(
                            (r) => r.month === m.value && r.level === lvl
                          );
                          return (
                            <td key={lvl} className="px-4 py-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedLevel(lvl);
                                  setSelectedMonth(m.value);
                                  onSectionChange('monthly');
                                }}
                                className="text-left hover:underline cursor-pointer"
                              >
                                {rep ? (
                                  <span className="inline-flex items-center gap-1.5">
                                    <StatusText status={rep.status} />
                                    {rep.noMovements && (
                                      <span className="text-[11px] font-medium text-slate-500">
                                        · Sin movimientos SACE
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">Sin iniciar</span>
                                )}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => onSectionChange('history')}
              className="px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 text-blue-700 cursor-pointer"
            >
              Ver historial completo de meses anteriores →
            </button>
          </div>

          <div className="bg-white border border-slate-200">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileBarChart2 className="w-4 h-4 text-blue-700" />
                Cuadros Estadísticos Anuales ({year})
              </h2>
              <button
                type="button"
                onClick={() => onSectionChange('annual')}
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
              >
                Ir a cuadros anuales
              </button>
            </div>
            <div className="divide-y divide-slate-200">
              {availableLevels.map((lvl) => {
                const rep = annualReports.find((r) => r.level === lvl);
                return (
                  <div
                    key={lvl}
                    className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50"
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-slate-900">
                        Cuadros Anuales · {getSchoolLevelLabel(lvl, school)}
                      </p>
                      {rep ? (
                        <StatusText status={rep.status} />
                      ) : (
                        <span className="text-xs text-slate-400">Pendiente de registro</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedLevel(lvl);
                        onSectionChange('annual');
                      }}
                      className="px-3.5 py-1.5 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      {rep ? 'Abrir cuadro' : 'Iniciar captura'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {activeSection === 'parteMensual' && (
        <ParteMensualEditor
          year={year}
          month={selectedMonth}
          level={selectedLevel}
          school={school}
          profile={profile}
          prefetchedReport={currentParteMensualReport}
          prefetchedLoaded={loadedFlags.parte}
          prefetchedParteMensualReports={parteMensualReports}
        />
      )}

      {activeSection === 'monthly' && (
        <MovimientosSaceEditor
          year={year}
          month={selectedMonth}
          level={selectedLevel}
          school={school}
          profile={profile}
          prefetchedReport={currentMonthlyReport}
          prefetchedLoaded={loadedFlags.monthly}
        />
      )}

      {activeSection === 'annual' && selectedLevel === 'prebasica' && (
        <PrebasicaAnnualEditor
          year={year}
          school={school}
          profile={profile}
          prefetchedReport={currentAnnualReport}
          prefetchedLoaded={loadedFlags.annual}
          prefetchedParteMensualReports={parteMensualReports}
        />
      )}

      {activeSection === 'annual' && selectedLevel === 'basica' && (
        <BasicaAnnualEditor
          year={year}
          school={school}
          profile={profile}
          prefetchedReport={currentAnnualReport}
          prefetchedLoaded={loadedFlags.annual}
          prefetchedParteMensualReports={parteMensualReports}
        />
      )}

      {activeSection === 'annual' && selectedLevel === 'media' && (
        <MediaAnnualEditor
          year={year}
          school={school}
          profile={profile}
          prefetchedReport={currentAnnualReport}
          prefetchedLoaded={loadedFlags.annual}
          prefetchedParteMensualReports={parteMensualReports}
        />
      )}

      {activeSection === 'history' && (
        <ReportHistoryDirector
          year={year}
          school={school}
          directorName={profile.displayName}
          directorDni={profile.dni}
          parteMensualReports={parteMensualReports}
          monthlyReports={monthlyReports}
          onOpenReport={(target) => {
            setSelectedMonth(target.month);
            setSelectedLevel(target.level);
            onSectionChange(target.section);
          }}
        />
      )}

      {activeSection === 'activities' && (
        <ActivityComplianceDirector
          year={year}
          school={school}
          activities={activities}
          compliances={activityCompliances}
          deadlines={districtDeadlines}
          parteMensualReports={parteMensualReports}
          monthlyReports={monthlyReports}
          annualReports={annualReports}
        />
      )}
    </div>
  );
}
