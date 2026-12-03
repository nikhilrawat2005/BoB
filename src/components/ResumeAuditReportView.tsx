import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type {
  ResumeAuditHistoryItem,
  ResumeAuditHistoryMeta,
  ResumeAuditReport,
} from '../lib/api';

const BREAKDOWN_CATEGORIES: { key: string; label: string; max: number }[] = [
  { key: 'atsFormatAndParseability', label: 'ATS Format & Geometry', max: 25 },
  { key: 'headerAndOnlinePresence', label: 'Header & Contact Footprint', max: 10 },
  { key: 'educationAndCredentials', label: 'Education & Credentials', max: 15 },
  { key: 'hardSkillsAndCategoryGroups', label: 'Hard Skills & Category Groups', max: 15 },
  { key: 'projectsAndExperienceQuality', label: 'Projects & Quantified Outcomes', max: 15 },
  { key: 'contentImpactAndActionVerbs', label: 'Action Verbs & Google X-Y-Z', max: 20 },
];

function scoreColor(score: number): string {
  if (score >= 85) return '#10b981';
  if (score >= 75) return '#38bdf8';
  return '#f59e0b';
}

function statusColors(status?: string): { fg: string; bg: string } {
  const s = String(status || '').toUpperCase();
  if (s === 'EXCELLENT') return { fg: '#10b981', bg: 'rgba(16, 185, 129, 0.14)' };
  if (s === 'GOOD') return { fg: '#38bdf8', bg: 'rgba(56, 189, 248, 0.14)' };
  if (s === 'CRITICAL_ERROR') return { fg: '#f43f5e', bg: 'rgba(244, 63, 94, 0.14)' };
  return { fg: '#f59e0b', bg: 'rgba(245, 158, 11, 0.14)' };
}

export function ResumeAuditReportView({
  report,
  historyMeta,
}: {
  report: ResumeAuditReport;
  historyMeta?: ResumeAuditHistoryMeta | null;
}) {
  const score = report.overallAtsScore ?? 0;
  const col = scoreColor(score);
  const delta = historyMeta?.scoreDelta;
  const exec = report.executiveSummary || {};
  const priorities = exec.top3PrioritiesToReach75Plus || [];
  const breakdown = report.scoreBreakdown || {};
  const positives = report.positivePoints || [];
  const issues = report.deterministicIssues || [];
  const sections = report.sectionsAudited || [];
  const rewrites = report.bulletPointAudits || [];
  const kw = report.missingKeywordsAnalysis;

  return (
    <View style={styles.wrap}>
      {/* Hero Score & Executive Summary */}
      <View style={styles.card}>
        <View style={styles.heroRow}>
          <View style={[styles.scoreCircle, { borderColor: col }]}>
            <Text style={[styles.scoreNum, { color: col }]}>{score}</Text>
            <Text style={styles.scoreDenom}>/ 100</Text>
          </View>
          <View style={styles.heroMeta}>
            <View style={[styles.tierPill, { backgroundColor: col + '22', borderColor: col + '55' }]}>
              <Text style={[styles.tierText, { color: col }]}>
                {report.performanceTier || (score >= 75 ? 'ATS Ready' : 'Needs Improvement')}
              </Text>
            </View>
            {typeof delta === 'number' && delta !== 0 && (
              <View
                style={[
                  styles.deltaPill,
                  {
                    backgroundColor:
                      delta > 0 ? 'rgba(16, 185, 129, 0.14)' : 'rgba(244, 63, 94, 0.14)',
                    borderColor:
                      delta > 0 ? 'rgba(16, 185, 129, 0.4)' : 'rgba(244, 63, 94, 0.4)',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.deltaText,
                    { color: delta > 0 ? '#10b981' : '#f43f5e' },
                  ]}
                >
                  {delta > 0 ? `▲ +${delta}` : `▼ ${delta}`} pts since last audit
                </Text>
              </View>
            )}
            {!!report.filename && (
              <Text style={styles.fileCaption} numberOfLines={1}>
                {report.filename}
                {report.pageCount ? ` · ${report.pageCount} page(s)` : ''}
              </Text>
            )}
          </View>
        </View>

        {!!exec.oneLineVerdict && (
          <View style={styles.verdictBox}>
            <Text style={styles.verdictTitle}>Executive Verdict</Text>
            <Text style={styles.verdictBody}>{exec.oneLineVerdict}</Text>
          </View>
        )}

        {priorities.length > 0 && (
          <View style={styles.prioritiesBox}>
            <Text style={styles.subTitle}>Top 3 Priorities for Shortlisting</Text>
            {priorities.map((p, idx) => (
              <View key={idx} style={styles.bulletRow}>
                <Text style={styles.bulletNum}>{idx + 1}.</Text>
                <Text style={styles.bulletText}>{p}</Text>
              </View>
            ))}
          </View>
        )}
      </View>

      {/* 6-Category Breakdown */}
      {Object.keys(breakdown).length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>6-Category Score Breakdown</Text>
          <View style={{ gap: 12 }}>
            {BREAKDOWN_CATEGORIES.map((cat) => {
              const item = breakdown[cat.key];
              if (!item) return null;
              const max = item.max || cat.max;
              const pct = Math.min(100, Math.max(0, Math.round((item.score / max) * 100)));
              const barColor = pct >= 75 ? '#10b981' : pct >= 50 ? '#f59e0b' : '#f43f5e';
              const deductions = item.deductions || [];
              return (
                <View key={cat.key} style={styles.breakdownItem}>
                  <View style={styles.breakdownTop}>
                    <Text style={styles.breakdownLabel}>{cat.label}</Text>
                    <Text style={[styles.breakdownScore, { color: barColor }]}>
                      {item.score}/{max} ({pct}%)
                    </Text>
                  </View>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: `${pct}%`, backgroundColor: barColor }]} />
                  </View>
                  {deductions.length > 0 ? (
                    <View style={styles.deductionsWrap}>
                      {deductions.map((d, di) => (
                        <View key={di} style={styles.deductionTag}>
                          <Text style={styles.deductionPts}>{d.points} pts</Text>
                          <Text style={styles.deductionReason}>{d.reason}</Text>
                        </View>
                      ))}
                    </View>
                  ) : item.verdict ? (
                    <Text style={styles.verdictMuted}>{item.verdict}</Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>
      )}

      {/* Deterministic Positives vs Issues */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Positives & Structural Flags</Text>

        {positives.length > 0 && (
          <View style={styles.flagGroup}>
            <Text style={[styles.subTitle, { color: '#10b981' }]}>
              Verified Strengths ({positives.length})
            </Text>
            {positives.map((p, idx) => (
              <View key={idx} style={styles.bulletRow}>
                <Text style={[styles.bulletNum, { color: '#10b981' }]}>✓</Text>
                <Text style={styles.bulletText}>
                  {typeof p === 'string' ? p : p.detail}
                </Text>
              </View>
            ))}
          </View>
        )}

        <View style={styles.flagGroup}>
          <Text style={[styles.subTitle, { color: issues.length ? '#f43f5e' : '#10b981' }]}>
            Deterministic Issues ({issues.length})
          </Text>
          {issues.length === 0 ? (
            <Text style={styles.okNote}>
              Zero structural violations detected. Single-column ATS layout verified.
            </Text>
          ) : (
            issues.map((iss, idx) => (
              <View key={idx} style={styles.issueCard}>
                <View style={styles.issueHead}>
                  <Text style={styles.issueSection}>{iss.section || 'General'}</Text>
                  {!!iss.severity && (
                    <Text style={styles.issueSev}>{iss.severity}</Text>
                  )}
                </View>
                <Text style={styles.issueDetail}>
                  {iss.detail || iss.gap_message || 'Structural issue detected'}
                </Text>
                {!!iss.action_fix && (
                  <Text style={styles.issueFix}>Fix: {iss.action_fix}</Text>
                )}
              </View>
            ))
          )}
        </View>
      </View>

      {/* Section-by-Section Diagnostics */}
      {sections.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Section-by-Section Audit</Text>
          <View style={{ gap: 10 }}>
            {sections.map((sec, idx) => {
              const sc = statusColors(sec.status);
              return (
                <View key={idx} style={styles.sectionCard}>
                  <View style={styles.sectionTop}>
                    <Text style={styles.sectionName}>{sec.sectionName}</Text>
                    <View style={[styles.sectionBadge, { backgroundColor: sc.bg }]}>
                      <Text style={[styles.sectionBadgeText, { color: sc.fg }]}>
                        {sec.status || 'AUDITED'}
                      </Text>
                    </View>
                  </View>
                  {(sec.plusPoints || []).length > 0 && (
                    <Text style={styles.secLine}>
                      <Text style={styles.secStrong}>Strengths: </Text>
                      {sec.plusPoints!.join(' · ')}
                    </Text>
                  )}
                  {(sec.mistakesAndGaps || []).length > 0 && (
                    <Text style={[styles.secLine, { color: '#fca5a5' }]}>
                      <Text style={[styles.secStrong, { color: '#f43f5e' }]}>Gaps: </Text>
                      {sec.mistakesAndGaps!.join(' · ')}
                    </Text>
                  )}
                  {!!sec.actionableAdvice && (
                    <Text style={[styles.secLine, { color: '#bae6fd' }]}>
                      <Text style={[styles.secStrong, { color: '#00f2fe' }]}>Action: </Text>
                      {sec.actionableAdvice}
                    </Text>
                  )}
                </View>
              );
            })}
          </View>
        </View>
      )}

      {/* Bullet Point Rewrites */}
      {rewrites.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Bullet Rewrites (Google X-Y-Z)</Text>
          <View style={{ gap: 10 }}>
            {rewrites.map((rw, idx) => (
              <View key={idx} style={styles.rewriteCard}>
                <Text style={styles.rwTagWeak}>ORIGINAL (WEAK)</Text>
                <Text style={styles.rwOriginal}>{rw.originalBullet}</Text>
                {!!rw.critique && (
                  <Text style={styles.rwCritique}>{rw.critique}</Text>
                )}
                <Text style={styles.rwTagStrong}>ATS REWRITE (GOOGLE X-Y-Z)</Text>
                <Text style={styles.rwOptimized}>{rw.optimizedRewrite}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {/* Missing Keywords Analysis */}
      {kw && (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Keywords Alignment</Text>
          {!!kw.detectedDomain && (
            <Text style={styles.kwDomain}>
              Detected Role/Domain:{' '}
              <Text style={styles.kwDomainVal}>{kw.detectedDomain}</Text>
            </Text>
          )}
          <View style={styles.kwGroup}>
            <Text style={styles.subTitle}>Present Keywords</Text>
            <View style={styles.pillsWrap}>
              {(kw.presentKeywords || []).length > 0 ? (
                kw.presentKeywords!.map((k, i) => (
                  <View key={i} style={[styles.kwPill, styles.kwPresent]}>
                    <Text style={[styles.kwPillText, { color: '#10b981' }]}>{k}</Text>
                  </View>
                ))
              ) : (
                <Text style={styles.verdictMuted}>None detected</Text>
              )}
            </View>
          </View>

          <View style={styles.kwGroup}>
            <Text style={styles.subTitle}>Recommended Keywords to Inject</Text>
            <View style={styles.pillsWrap}>
              {(kw.recommendedKeywordsToInject || []).length > 0 ? (
                kw.recommendedKeywordsToInject!.map((k, i) => (
                  <View key={i} style={[styles.kwPill, styles.kwInject]}>
                    <Text style={[styles.kwPillText, { color: '#00f2fe' }]}>+ {k}</Text>
                  </View>
                ))
              ) : (
                <Text style={styles.verdictMuted}>Fully aligned</Text>
              )}
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

export function ResumeHistoryTimeline({
  history,
}: {
  history: ResumeAuditHistoryItem[];
}) {
  if (!history || history.length === 0) {
    return (
      <View style={styles.card}>
        <Text style={styles.cardTitle}>ATS Score Progress & History</Text>
        <Text style={styles.verdictMuted}>
          No previous audits recorded yet. Audit or build a resume to track score progression.
        </Text>
      </View>
    );
  }

  const latest = history[0];
  const oldest = history[history.length - 1];
  const progress = (latest.overallAtsScore || 0) - (oldest.overallAtsScore || 0);

  return (
    <View style={styles.card}>
      <View style={styles.historyHeader}>
        <Text style={styles.cardTitle}>ATS Score Progress & History</Text>
        <Text style={styles.historySummary}>
          {history.length} scan(s) ·{' '}
          <Text style={{ color: progress >= 0 ? '#10b981' : '#f59e0b', fontWeight: '800' }}>
            {progress >= 0 ? `+${progress}` : progress} pts
          </Text>
        </Text>
      </View>

      <View style={{ gap: 10 }}>
        {history.map((item, idx) => {
          const col = scoreColor(item.overallAtsScore || 0);
          const dateLabel = item.createdAt
            ? new Date(item.createdAt).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })
            : 'Earlier';
          const delta = item.scoreDelta || 0;

          return (
            <View
              key={item.id || idx}
              style={[styles.timelineItem, idx === 0 && styles.timelineLatest]}
            >
              <View style={styles.timelineTop}>
                <View style={styles.timelineScoreRow}>
                  <View style={[styles.timelineDot, { backgroundColor: col }]} />
                  <Text style={styles.timelineScore}>
                    {item.overallAtsScore}
                    <Text style={styles.timelineDenom}> / 100</Text>
                  </Text>
                  {idx === 0 && delta !== 0 && (
                    <Text
                      style={[
                        styles.timelineDelta,
                        { color: delta > 0 ? '#10b981' : '#f43f5e' },
                      ]}
                    >
                      {delta > 0 ? `▲ +${delta}` : `▼ ${delta}`}
                    </Text>
                  )}
                </View>
                <Text style={styles.timelineDate}>{dateLabel}</Text>
              </View>
              <Text style={styles.timelineFile} numberOfLines={1}>
                {item.filename || 'resume.pdf'} · {item.performanceTier || 'ATS Scan'}
              </Text>
              {!!item.executiveSummary?.oneLineVerdict && (
                <Text style={styles.timelineVerdict} numberOfLines={2}>
                  {item.executiveSummary.oneLineVerdict}
                </Text>
              )}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  card: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.14)',
    gap: 12,
  },
  cardTitle: { color: '#f8fafc', fontSize: 14, fontWeight: '800' },
  subTitle: { color: '#cbd5e1', fontSize: 12, fontWeight: '800' },

  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  scoreCircle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 3.5,
    backgroundColor: '#131826',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreNum: { fontSize: 28, fontWeight: '900', lineHeight: 32 },
  scoreDenom: { color: '#64748b', fontSize: 11, fontWeight: '700' },
  heroMeta: { flex: 1, gap: 6 },
  tierPill: {
    alignSelf: 'flex-start',
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  tierText: { fontSize: 11.5, fontWeight: '800' },
  deltaPill: {
    alignSelf: 'flex-start',
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  deltaText: { fontSize: 11, fontWeight: '800' },
  fileCaption: { color: '#94a3b8', fontSize: 11.5 },

  verdictBox: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 11,
    borderWidth: 1,
    borderColor: '#1e293b',
    gap: 4,
  },
  verdictTitle: { color: '#00f2fe', fontSize: 11, fontWeight: '800' },
  verdictBody: { color: '#e2e8f0', fontSize: 12.5, lineHeight: 18 },
  prioritiesBox: { gap: 6 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  bulletNum: { color: '#38bdf8', fontSize: 12, fontWeight: '800', minWidth: 14 },
  bulletText: { flex: 1, color: '#cbd5e1', fontSize: 12.5, lineHeight: 18 },

  breakdownItem: { gap: 5 },
  breakdownTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  breakdownLabel: { flex: 1, color: '#e2e8f0', fontSize: 12.5, fontWeight: '700' },
  breakdownScore: { fontSize: 12, fontWeight: '800' },
  track: {
    height: 7,
    backgroundColor: '#131826',
    borderRadius: 4,
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: 4 },
  deductionsWrap: { gap: 4, marginTop: 2 },
  deductionTag: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: 'rgba(244, 63, 94, 0.08)',
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  deductionPts: { color: '#f43f5e', fontSize: 11, fontWeight: '900' },
  deductionReason: { flex: 1, color: '#fca5a5', fontSize: 11.5, lineHeight: 16 },
  verdictMuted: { color: '#64748b', fontSize: 11.5, lineHeight: 16 },

  flagGroup: { gap: 6 },
  okNote: { color: '#10b981', fontSize: 12.5, fontWeight: '600' },
  issueCard: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.28)',
    gap: 4,
  },
  issueHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  issueSection: { color: '#f8fafc', fontSize: 12, fontWeight: '800' },
  issueSev: { color: '#f43f5e', fontSize: 10.5, fontWeight: '900' },
  issueDetail: { color: '#fca5a5', fontSize: 12, lineHeight: 17 },
  issueFix: { color: '#7dd3fc', fontSize: 11.5, lineHeight: 16 },

  sectionCard: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 11,
    borderWidth: 1,
    borderColor: '#1e293b',
    gap: 5,
  },
  sectionTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  sectionName: { flex: 1, color: '#f8fafc', fontSize: 13, fontWeight: '800' },
  sectionBadge: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  sectionBadgeText: { fontSize: 10, fontWeight: '900' },
  secLine: { color: '#cbd5e1', fontSize: 12, lineHeight: 17 },
  secStrong: { fontWeight: '800', color: '#f8fafc' },

  rewriteCard: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 11,
    borderWidth: 1,
    borderColor: '#1e293b',
    gap: 5,
  },
  rwTagWeak: { color: '#f43f5e', fontSize: 10, fontWeight: '900' },
  rwOriginal: { color: '#fca5a5', fontSize: 12, lineHeight: 17 },
  rwCritique: { color: '#f59e0b', fontSize: 11.5, lineHeight: 16 },
  rwTagStrong: { color: '#10b981', fontSize: 10, fontWeight: '900', marginTop: 4 },
  rwOptimized: { color: '#ecfdf5', fontSize: 12.5, fontWeight: '700', lineHeight: 18 },

  kwDomain: { color: '#94a3b8', fontSize: 12.5 },
  kwDomainVal: { color: '#00f2fe', fontWeight: '800' },
  kwGroup: { gap: 6 },
  pillsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  kwPill: { borderRadius: 8, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 4 },
  kwPresent: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  kwInject: {
    backgroundColor: 'rgba(0, 242, 254, 0.1)',
    borderColor: 'rgba(0, 242, 254, 0.32)',
  },
  kwPillText: { fontSize: 11.5, fontWeight: '700' },

  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  historySummary: { color: '#94a3b8', fontSize: 11.5 },
  timelineItem: {
    backgroundColor: '#131826',
    borderRadius: 10,
    padding: 11,
    borderWidth: 1,
    borderColor: '#1e293b',
    gap: 4,
  },
  timelineLatest: { borderColor: 'rgba(0, 242, 254, 0.35)' },
  timelineTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  timelineScoreRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  timelineDot: { width: 8, height: 8, borderRadius: 4 },
  timelineScore: { color: '#f8fafc', fontSize: 14, fontWeight: '900' },
  timelineDenom: { color: '#64748b', fontSize: 11, fontWeight: '600' },
  timelineDelta: { fontSize: 11.5, fontWeight: '800' },
  timelineDate: { color: '#64748b', fontSize: 11 },
  timelineFile: { color: '#cbd5e1', fontSize: 12, fontWeight: '700' },
  timelineVerdict: { color: '#94a3b8', fontSize: 11.5, lineHeight: 16 },
});
