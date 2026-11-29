import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import {
  InfoCard,
  PremiumPanel,
  ScreenShell,
  SectionHeader,
  StatusPill,
} from '../components/MobilePrimitives';
import { colors, radii, shadows, spacing, typography } from '../theme';

const MAP_HEIGHT = 380;
// City labels always render on the dark map canvas (#0B1220).
// White is intentional here and not a theme token oversight.
const MAP_LABEL_COLOR = '#FFFFFF';

type CityId =
  | 'amman' | 'irbid' | 'zarqa' | 'aqaba' | 'salt'
  | 'karak' | 'mafraq' | 'jerash' | 'madaba' | 'ramtha';

interface CityNode {
  id: CityId;
  name: string;
  shortName: string;
  x: number;
  y: number;
  isCapital: boolean;
  population: string;
  region: 'north' | 'central' | 'south';
}

interface Corridor {
  id: string;
  from: CityId;
  to: CityId;
  rides: number;
  packages: number;
  avgPrice: number;
  avgDuration: string;
  demand: 'high' | 'medium' | 'low';
}

const CITIES: CityNode[] = [
  { id: 'amman',  name: 'Amman',     shortName: 'AMM', x: 0.52, y: 0.28, isCapital: true,  population: '4M',   region: 'central' },
  { id: 'irbid',  name: 'Irbid',     shortName: 'IRB', x: 0.68, y: 0.12, isCapital: false, population: '750K', region: 'north'   },
  { id: 'zarqa',  name: 'Zarqa',     shortName: 'ZAR', x: 0.62, y: 0.38, isCapital: false, population: '550K', region: 'central' },
  { id: 'aqaba',  name: 'Aqaba',     shortName: 'AQJ', x: 0.82, y: 0.88, isCapital: false, population: '150K', region: 'south'   },
  { id: 'salt',   name: 'As-Salt',   shortName: 'SLT', x: 0.44, y: 0.32, isCapital: false, population: '100K', region: 'central' },
  { id: 'karak',  name: 'Al-Karak',  shortName: 'KRK', x: 0.38, y: 0.58, isCapital: false, population: '80K',  region: 'south'   },
  { id: 'mafraq', name: 'Mafraq',    shortName: 'MFR', x: 0.78, y: 0.22, isCapital: false, population: '70K',  region: 'north'   },
  { id: 'jerash', name: 'Jerash',    shortName: 'JRS', x: 0.60, y: 0.16, isCapital: false, population: '50K',  region: 'north'   },
  { id: 'madaba', name: 'Madaba',    shortName: 'MDB', x: 0.46, y: 0.42, isCapital: false, population: '60K',  region: 'central' },
  { id: 'ramtha', name: 'Ar-Ramtha', shortName: 'RMT', x: 0.72, y: 0.08, isCapital: false, population: '90K',  region: 'north'   },
];

const CORRIDORS: Corridor[] = [
  { id: 'c1',  from: 'amman', to: 'irbid',  rides: 1240, packages: 340, avgPrice: 5.5,  avgDuration: '1h 15m', demand: 'high'   },
  { id: 'c2',  from: 'amman', to: 'aqaba',  rides: 890,  packages: 520, avgPrice: 18.0, avgDuration: '3h 30m', demand: 'high'   },
  { id: 'c3',  from: 'amman', to: 'zarqa',  rides: 2100, packages: 180, avgPrice: 3.0,  avgDuration: '30m',    demand: 'high'   },
  { id: 'c4',  from: 'amman', to: 'salt',   rides: 680,  packages: 120, avgPrice: 2.5,  avgDuration: '25m',    demand: 'medium' },
  { id: 'c5',  from: 'amman', to: 'karak',  rides: 450,  packages: 90,  avgPrice: 6.5,  avgDuration: '1h',     demand: 'medium' },
  { id: 'c6',  from: 'irbid', to: 'jerash', rides: 320,  packages: 80,  avgPrice: 3.5,  avgDuration: '40m',    demand: 'medium' },
  { id: 'c7',  from: 'irbid', to: 'mafraq', rides: 280,  packages: 60,  avgPrice: 4.0,  avgDuration: '45m',    demand: 'low'    },
  { id: 'c8',  from: 'amman', to: 'madaba', rides: 520,  packages: 150, avgPrice: 4.0,  avgDuration: '35m',    demand: 'medium' },
  { id: 'c9',  from: 'irbid', to: 'ramtha', rides: 390,  packages: 45,  avgPrice: 2.0,  avgDuration: '20m',    demand: 'low'    },
  { id: 'c10', from: 'salt',  to: 'zarqa',  rides: 210,  packages: 70,  avgPrice: 3.5,  avgDuration: '30m',    demand: 'low'    },
  { id: 'c11', from: 'karak', to: 'aqaba',  rides: 180,  packages: 200, avgPrice: 8.0,  avgDuration: '1h 45m', demand: 'medium' },
  { id: 'c12', from: 'amman', to: 'jerash', rides: 610,  packages: 110, avgPrice: 4.5,  avgDuration: '50m',    demand: 'medium' },
];

const TOTAL_RIDES      = CORRIDORS.reduce((s, c) => s + c.rides,    0);
const TOTAL_PACKAGES   = CORRIDORS.reduce((s, c) => s + c.packages, 0);
const ACTIVE_CORRIDORS = CORRIDORS.filter(c => c.demand === 'high').length;

// Module-level lookup — no need to recompute inside the component
const CITY_MAP = Object.fromEntries(CITIES.map(c => [c.id, c])) as Record<CityId, CityNode>;

function getDemandColor(demand: Corridor['demand']): string {
  if (demand === 'high')   return colors.teal;
  if (demand === 'medium') return colors.blue;
  return colors.muted;
}

function getRegionColor(region: CityNode['region']): string {
  if (region === 'north')   return colors.blue;
  if (region === 'central') return colors.teal;
  return colors.gold;
}

// ── Extracted sub-components: hooks stay at component top level ──────────────

interface CorridorLayerProps {
  corridors: Corridor[];
  hoveredId: string | null;
  mapWidth: number;
  onPressIn: (id: string) => void;
  onPressOut: () => void;
}

const CorridorLayer = React.memo(function CorridorLayer({
  corridors, hoveredId, mapWidth, onPressIn, onPressOut,
}: CorridorLayerProps) {
  return (
    <>
      {corridors.map(corridor => {
        const from = CITY_MAP[corridor.from];
        const to   = CITY_MAP[corridor.to];
        const x1 = from.x * mapWidth;
        const y1 = from.y * MAP_HEIGHT;
        const x2 = to.x   * mapWidth;
        const y2 = to.y   * MAP_HEIGHT;
        const midX = (x1 + x2) / 2;
        const midY = (y1 + y2) / 2 - 10;
        const isActive = hoveredId === corridor.id;
        const isDimmed = hoveredId !== null && !isActive;
        const dc = getDemandColor(corridor.demand);

        return (
          <Pressable
            key={corridor.id}
            accessible
            accessibilityRole="button"
            accessibilityLabel={`خط ${from.name} إلى ${to.name}، ${corridor.rides} مشوار، ${corridor.avgPrice} دينار`}
            accessibilityHint="اضغط لإبراز هذا الخط"
            style={[
              styles.corridorPressable,
              {
                left:    Math.min(x1, x2),
                top:     Math.min(y1, y2),
                width:   Math.max(Math.abs(x2 - x1), 20),
                height:  Math.max(Math.abs(y2 - y1), 20),
                opacity: isDimmed ? 0.15 : 1,
              },
            ]}
            onPressIn={() => onPressIn(corridor.id)}
            onPressOut={onPressOut}
            testID={`corridor-${corridor.id}`}
          >
            <View
              style={[
                styles.corridorLine,
                {
                  backgroundColor: dc,
                  opacity: isActive ? 1 : 0.5,
                  transform: [{ rotate: `${Math.atan2(y2 - y1, x2 - x1)}rad` }],
                },
              ]}
            />
            <View style={[styles.corridorLabel, { left: midX, top: midY }, isActive && styles.corridorLabelActive]}>
              <Text style={[styles.corridorPrice, { color: dc }]}>JOD {corridor.avgPrice}</Text>
              <Text style={styles.corridorDuration}>{corridor.avgDuration}</Text>
            </View>
          </Pressable>
        );
      })}
    </>
  );
});

interface CityLayerProps {
  selectedCity: CityId | null;
  hoveredId: string | null;
  mapWidth: number;
  onPress: (id: CityId) => void;
}

const CityLayer = React.memo(function CityLayer({
  selectedCity, hoveredId, mapWidth, onPress,
}: CityLayerProps) {
  return (
    <>
      {CITIES.map(city => {
        const isSelected = selectedCity === city.id;
        const hovered    = hoveredId ? CORRIDORS.find(c => c.id === hoveredId) : null;
        const isRelated  = !hovered || hovered.from === city.id || hovered.to === city.id;
        const rc = getRegionColor(city.region);
        const regionLabel = city.region === 'north' ? 'الشمال' : city.region === 'central' ? 'الوسط' : 'الجنوب';

        return (
          <Pressable
            key={city.id}
            accessible
            accessibilityRole="button"
            accessibilityLabel={`${city.name}، ${city.population} ساكن، ${regionLabel}`}
            accessibilityHint={isSelected ? 'اضغط لإلغاء التحديد' : 'اضغط لعرض خطوط هذه المدينة'}
            accessibilityState={{ selected: isSelected }}
            style={({ pressed }) => [
              styles.cityNode,
              { left: city.x * mapWidth - 28, top: city.y * MAP_HEIGHT - 28, opacity: isRelated ? 1 : 0.25 },
              pressed && styles.cityPressed,
              isSelected && styles.citySelectedScale,
            ]}
            onPress={() => onPress(city.id)}
            testID={`city-${city.id}`}
          >
            <View
              style={[
                styles.cityDot,
                { backgroundColor: city.isCapital ? colors.navy : colors.surface, borderColor: rc, shadowColor: rc },
                isSelected && styles.cityDotSelected,
              ]}
            >
              {city.isCapital && <Text style={styles.capitalStar}>★</Text>}
            </View>
            <View style={styles.cityLabelGroup}>
              <Text style={[styles.cityShortName, isSelected && styles.cityShortNameBold]}>
                {city.shortName}
              </Text>
              <Text style={styles.cityFullName}>{city.name}</Text>
            </View>
            <View style={[styles.cityPopBadge, { backgroundColor: `${rc}18` }]}>
              <Text style={[styles.cityPop, { color: rc }]}>{city.population}</Text>
            </View>
          </Pressable>
        );
      })}
    </>
  );
});

interface CorridorDetailCardProps {
  corridor: Corridor;
  selectedCity: CityId;
  onPressIn: (id: string) => void;
  onPressOut: () => void;
}

const CorridorDetailCard = React.memo(function CorridorDetailCard({
  corridor, selectedCity, onPressIn, onPressOut,
}: CorridorDetailCardProps) {
  const other = CITY_MAP[corridor.from === selectedCity ? corridor.to : corridor.from];
  const dc = getDemandColor(corridor.demand);
  return (
    <Pressable
      style={({ pressed }) => [styles.corridorCard, pressed && styles.corridorCardPressed]}
      onPressIn={() => onPressIn(corridor.id)}
      onPressOut={onPressOut}
      accessible
      accessibilityRole="button"
      accessibilityLabel={`${CITY_MAP[corridor.from].name} إلى ${other.name}، ${corridor.rides} مشوار، ${corridor.avgPrice} دينار`}
      accessibilityHint="اضغط لإبراز هذا الخط على الخريطة"
    >
      <View style={styles.corridorCardLeft}>
        <View style={[styles.corridorIndicator, { backgroundColor: dc }]} />
        <View>
          <Text style={styles.corridorRoute}>{CITY_MAP[corridor.from].shortName} → {CITY_MAP[corridor.to].shortName}</Text>
          <Text style={styles.corridorCities}>{CITY_MAP[corridor.from].name} ↔ {other.name}</Text>
        </View>
      </View>
      <View style={styles.corridorCardRight}>
        <View style={styles.corridorStats}>
          <View style={styles.corridorStat}><Ionicons name="car"  size={14} color={colors.teal} /><Text style={styles.corridorStatText}>{corridor.rides}</Text></View>
          <View style={styles.corridorStat}><Ionicons name="cube" size={14} color={colors.blue} /><Text style={styles.corridorStatText}>{corridor.packages}</Text></View>
        </View>
        <Text style={[styles.corridorPrice, { color: dc }]}>JOD {corridor.avgPrice}</Text>
      </View>
    </Pressable>
  );
});

// ── Main screen ───────────────────────────────────────────────────────────────

const MapScreen = React.memo(function MapScreen() {
  const { width: screenWidth } = useWindowDimensions();
  const mapWidth = Math.max(280, screenWidth - spacing.lg * 2);
  const [selectedCity, setSelectedCity]     = useState<CityId | null>(null);
  const [hoveredCorridor, setHoveredCorridor] = useState<string | null>(null);

  const selectedCorridors = useMemo(
    () => selectedCity ? CORRIDORS.filter(c => c.from === selectedCity || c.to === selectedCity) : CORRIDORS,
    [selectedCity],
  );

  const topCorridors = useMemo(
    () => CORRIDORS.filter(c => c.demand === 'high')
      .sort((a, b) => (b.rides + b.packages) - (a.rides + a.packages))
      .slice(0, 5),
    [],
  );

  const selectedCityData = selectedCity ? CITY_MAP[selectedCity] : null;

  const handleCityPress      = useCallback((id: CityId) => setSelectedCity(p => p === id ? null : id), []);
  const handleCorridorIn     = useCallback((id: string) => setHoveredCorridor(id), []);
  const handleCorridorOut    = useCallback(() => setHoveredCorridor(null), []);

  return (
    <ScreenShell testID="map-screen">
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <SectionHeader eyebrow="نظام الحركة" title="خريطة شبكة الأردن" body="مشاوير وطرود مباشرة بين المدن لحظة بلحظة." />

        <View style={styles.globalStats}>
          {[
            { value: TOTAL_RIDES.toLocaleString(),    label: 'مشاوير',      color: colors.teal },
            { value: TOTAL_PACKAGES.toLocaleString(), label: 'طرود',        color: colors.blue },
            { value: String(ACTIVE_CORRIDORS),         label: 'خطوط نشطة',  color: colors.gold },
          ].map(s => (
            <View key={s.label} style={[styles.statPill, { backgroundColor: `${s.color}14` }]}>
              <Text style={[styles.statValue, { color: s.color }]}>{s.value}</Text>
              <Text style={styles.statLabel}>{s.label}</Text>
            </View>
          ))}
        </View>

        <PremiumPanel tone="dark" style={styles.mapContainer}>
          <View style={styles.mapHeader}>
            <Text style={styles.mapTitle}>شبكة النقل الوطنية</Text>
            <StatusPill
              label={selectedCity ? `مفلتر: ${selectedCityData?.name}` : 'كل المدن'}
              tone={selectedCity ? colors.cyan : colors.green}
              icon={selectedCity ? 'location' : 'globe'}
            />
          </View>

          <View style={styles.mapFrame}>
            <View style={[styles.mapInner, { width: mapWidth }]}>
              {/* Extracted components — no useMemo/useState inside JSX */}
              <CorridorLayer
                corridors={selectedCorridors}
                hoveredId={hoveredCorridor}
                mapWidth={mapWidth}
                onPressIn={handleCorridorIn}
                onPressOut={handleCorridorOut}
              />
              <CityLayer
                selectedCity={selectedCity}
                hoveredId={hoveredCorridor}
                mapWidth={mapWidth}
                onPress={handleCityPress}
              />
            </View>
          </View>

          <View style={styles.mapLegend}>
            {[
              { color: colors.teal, label: 'طلب مرتفع' },
              { color: colors.blue, label: 'متوسط'      },
              { color: colors.muted, label: 'منخفض'     },
              { color: colors.gold,  label: 'العاصمة'   },
            ].map(item => (
              <View key={item.label} style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: item.color }]} />
                <Text style={styles.legendText}>{item.label}</Text>
              </View>
            ))}
          </View>
        </PremiumPanel>

        {selectedCityData && selectedCity ? (
          <View style={styles.cityDetailPanel}>
            <View style={styles.cityDetailHeader}>
              <Text style={styles.cityDetailTitle}>{selectedCityData.name}</Text>
              <View style={[styles.regionBadge, { backgroundColor: `${getRegionColor(selectedCityData.region)}18` }]}>
                <Text style={[styles.regionBadgeText, { color: getRegionColor(selectedCityData.region) }]}>
                  {selectedCityData.region.toUpperCase()}
                </Text>
              </View>
            </View>
            <View style={styles.cityMetrics}>
              {[
                { value: selectedCorridors.reduce((s, c) => s + c.rides,    0).toLocaleString(), label: 'مشاوير', color: colors.teal },
                { value: selectedCorridors.reduce((s, c) => s + c.packages, 0).toLocaleString(), label: 'طرود',   color: colors.blue },
                { value: selectedCityData.population,                                              label: 'السكان', color: colors.gold },
              ].map(m => (
                <View key={m.label} style={styles.cityMetric}>
                  <Text style={[styles.cityMetricValue, { color: m.color }]}>{m.value}</Text>
                  <Text style={styles.cityMetricLabel}>{m.label}</Text>
                </View>
              ))}
            </View>
            <Text style={styles.cityDetailSection}>الخطوط النشطة</Text>
            {selectedCorridors
              .filter(c => c.from === selectedCity || c.to === selectedCity)
              .map(c => (
                <CorridorDetailCard
                  key={c.id}
                  corridor={c}
                  selectedCity={selectedCity}
                  onPressIn={handleCorridorIn}
                  onPressOut={handleCorridorOut}
                />
              ))}
          </View>
        ) : null}

        {!selectedCityData ? (
          <View style={styles.topCorridors}>
            <SectionHeader eyebrow="أكثر الخطوط حركة" title="أعلى الخطوط" body="أكثر الخطوط طلباً في الأردن" />
            {topCorridors.map(corridor => (
              <Pressable
                key={corridor.id}
                style={({ pressed }) => [styles.topCorridorCard, pressed && styles.topCorridorCardPressed]}
                onPress={() => handleCityPress(corridor.from)}
                accessible
                accessibilityRole="button"
                accessibilityLabel={`${CITY_MAP[corridor.from].name} إلى ${CITY_MAP[corridor.to].name}، ${corridor.rides} مشوار`}
                accessibilityHint="اضغط لعرض تفاصيل هذه المدينة"
              >
                <View style={[styles.topCorridorDot, { backgroundColor: colors.teal }]} />
                <View style={styles.topCorridorInfo}>
                  <Text style={styles.topCorridorRoute}>{CITY_MAP[corridor.from].name} → {CITY_MAP[corridor.to].name}</Text>
                  <Text style={styles.topCorridorMeta}>{corridor.rides} مشوار · {corridor.packages} طرد · {corridor.avgDuration}</Text>
                </View>
                <View style={styles.topCorridorRight}>
                  <Text style={[styles.topCorridorPrice, { color: colors.teal }]}>JOD {corridor.avgPrice}</Text>
                  <StatusPill label={corridor.demand} tone={colors.teal} icon="flash" />
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}

        <InfoCard
          icon="git-network"
          title="شبكة تغطي الأردن"
          body="المشاوير والطرود بتربط أهم ١٠ مدن. اضغط على أي مدينة أو خط لتشوف الطلب والسعر والمدة."
          tone={colors.cyan}
        />
      </ScrollView>
    </ScreenShell>
  );
});

const styles = StyleSheet.create({
  scroll: { gap: spacing.lg, paddingBottom: spacing.xxl },
  globalStats: { flexDirection: 'row', gap: spacing.sm },
  statPill: { flex: 1, borderRadius: radii.lg, padding: spacing.md, alignItems: 'center' },
  statValue: { ...typography.lead, fontWeight: '900' },
  statLabel: { ...typography.micro, fontWeight: '800', color: colors.muted, textTransform: 'uppercase', marginTop: 2 },
  mapContainer: { padding: spacing.lg },
  mapHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
  mapTitle: { ...typography.body, fontWeight: '900', color: colors.ink },
  mapFrame: { borderRadius: radii.xl, overflow: 'hidden', backgroundColor: '#0B1220', borderWidth: 1, borderColor: '#213047' },
  mapInner: { height: MAP_HEIGHT, position: 'relative' },
  corridorPressable: { position: 'absolute' },
  corridorLine: { position: 'absolute', height: 2, width: '100%', borderRadius: 1 },
  corridorLabel: { position: 'absolute', transform: [{ translateX: -30 }], alignItems: 'center', gap: 2 },
  corridorLabelActive: { transform: [{ translateX: -30 }, { scale: 1.1 }] },
  corridorPrice: { fontSize: 11, fontWeight: '900' },
  corridorDuration: { fontSize: 9, fontWeight: '700', color: colors.muted },
  cityNode: { position: 'absolute', alignItems: 'center', gap: 4, zIndex: 10 },
  cityPressed: { opacity: 0.8 },
  citySelectedScale: { transform: [{ scale: 1.15 }] },
  cityDot: { width: 36, height: 36, borderRadius: 18, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center', ...shadows.lift },
  cityDotSelected: { borderColor: colors.cyan, borderWidth: 3 },
  capitalStar: { fontSize: 14, color: colors.gold, fontWeight: '900' },
  cityLabelGroup: { alignItems: 'center', gap: 1 },
  cityShortName: { ...typography.caption, fontWeight: '800', letterSpacing: 0.5, color: MAP_LABEL_COLOR },
  cityShortNameBold: { fontWeight: '900' },
  cityFullName: { fontSize: 9, fontWeight: '700', textAlign: 'center', maxWidth: 70, color: MAP_LABEL_COLOR },
  cityPopBadge: { borderRadius: radii.pill, paddingHorizontal: 4, paddingVertical: 1 },
  cityPop: { fontSize: 8, fontWeight: '800' },
  mapLegend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.md, justifyContent: 'center' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 10, fontWeight: '700', color: colors.muted },
  cityDetailPanel: { gap: spacing.md },
  cityDetailHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cityDetailTitle: { ...typography.lead, fontWeight: '900', color: colors.ink },
  regionBadge: { borderRadius: radii.pill, paddingHorizontal: spacing.sm, paddingVertical: 4 },
  regionBadgeText: { ...typography.micro, fontWeight: '800', letterSpacing: 1 },
  cityMetrics: { flexDirection: 'row', gap: spacing.sm },
  cityMetric: { flex: 1, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.md, alignItems: 'center', borderWidth: 1, borderColor: colors.line },
  cityMetricValue: { ...typography.lead, fontWeight: '900' },
  cityMetricLabel: { ...typography.micro, fontWeight: '800', color: colors.muted, textTransform: 'uppercase', marginTop: 2 },
  cityDetailSection: { ...typography.caption, fontWeight: '800', color: colors.muted, textTransform: 'uppercase', marginBottom: spacing.xs },
  corridorCard: { backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.md, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm, borderWidth: 1, borderColor: colors.line },
  corridorCardPressed: { backgroundColor: colors.surfaceAlt },
  corridorCardLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 },
  corridorIndicator: { width: 4, height: 40, borderRadius: 2 },
  corridorRoute: { ...typography.body, fontWeight: '800', color: colors.ink },
  corridorCities: { ...typography.micro, fontWeight: '700', color: colors.muted, marginTop: 2 },
  corridorCardRight: { alignItems: 'flex-end', gap: 4 },
  corridorStats: { flexDirection: 'row', gap: spacing.md },
  corridorStat: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  corridorStatText: { ...typography.caption, fontWeight: '800', color: colors.text },
  topCorridors: { gap: spacing.md },
  topCorridorCard: { backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderWidth: 1, borderColor: colors.line },
  topCorridorCardPressed: { backgroundColor: colors.surfaceAlt },
  topCorridorDot: { width: 10, height: 10, borderRadius: 5 },
  topCorridorInfo: { flex: 1, gap: 2 },
  topCorridorRoute: { ...typography.body, fontWeight: '800', color: colors.ink },
  topCorridorMeta: { ...typography.micro, fontWeight: '700', color: colors.muted },
  topCorridorRight: { alignItems: 'flex-end', gap: 4 },
  topCorridorPrice: { ...typography.body, fontWeight: '900' },
});

export default MapScreen;
