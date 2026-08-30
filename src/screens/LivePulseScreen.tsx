import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Linking,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getLivePulse } from '../lib/api';

export default function LivePulseScreen() {
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<any>(null);
  const [city, setCity] = useState('New Delhi');
  const [cityInput, setCityInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async (targetCity?: string) => {
    try {
      const pulse = await getLivePulse(targetCity || city);
      setData(pulse);
    } catch (e) {
      console.error('[LivePulseScreen] Load error:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [city]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  function handleCitySearch() {
    if (!cityInput.trim()) return;
    const clean = cityInput.trim();
    setCity(clean);
    setLoading(true);
    loadData(clean);
  }

  if (loading && !data) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#00f2fe" />
        <Text style={styles.loadingText}>Fetching Realtime Live Radar...</Text>
      </View>
    );
  }

  const weather = data?.weather;
  const news = data?.news || [];
  const stocks = data?.stocks || [];

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        {
          paddingBottom: insets.bottom + 40,
          paddingLeft: insets.left + 16,
          paddingRight: insets.right + 16,
        },
      ]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            loadData();
          }}
          tintColor="#00f2fe"
        />
      }
    >
      {/* 1. Weather Radar Card */}
      <View style={styles.sectionCard}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardIcon}>🌦️</Text>
          <Text style={styles.cardTitle}>Global Atmosphere Radar</Text>
        </View>

        <View style={styles.searchRow}>
          <TextInput
            style={styles.cityInput}
            placeholder="Search location (e.g. Delhi, London)..."
            placeholderTextColor="#475569"
            value={cityInput}
            onChangeText={setCityInput}
            onSubmitEditing={handleCitySearch}
          />
          <TouchableOpacity
            style={styles.searchBtn}
            onPress={handleCitySearch}
            activeOpacity={0.8}
          >
            <Text style={styles.searchBtnText}>Locate ⚡</Text>
          </TouchableOpacity>
        </View>

        {weather ? (
          <View style={styles.weatherInfoBox}>
            <View style={styles.weatherTop}>
              <View>
                <Text style={styles.cityName}>{weather.city || city}</Text>
                <Text style={styles.weatherDesc}>{weather.condition || weather.description || 'Clear Sky'}</Text>
              </View>
              <Text style={styles.tempText}>{weather.temp ? `${weather.temp}°C` : '—'}</Text>
            </View>

            <View style={styles.weatherDetailsRow}>
              <View style={styles.weatherDetailPill}>
                <Text style={styles.wLabel}>HUMIDITY</Text>
                <Text style={styles.wVal}>{weather.humidity ? `${weather.humidity}%` : '—'}</Text>
              </View>
              <View style={styles.weatherDetailPill}>
                <Text style={styles.wLabel}>WIND SPEED</Text>
                <Text style={styles.wVal}>{weather.wind ? `${weather.wind} km/h` : '—'}</Text>
              </View>
              <View style={styles.weatherDetailPill}>
                <Text style={styles.wLabel}>AIR QUALITY</Text>
                <Text style={[styles.wVal, { color: '#10b981' }]}>{weather.aqi || 'Good'}</Text>
              </View>
            </View>
          </View>
        ) : (
          <Text style={styles.emptyText}>Weather data unavailable for this city.</Text>
        )}
      </View>

      {/* 2. Financial Markets & Crypto Tickers */}
      <View style={[styles.sectionCard, { marginTop: 14 }]}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardIcon}>📈</Text>
          <Text style={styles.cardTitle}>Market Pulse & Tickers</Text>
        </View>

        <View style={styles.stocksGrid}>
          {stocks.map((s: any, idx: number) => {
            const isPos = (s.change || 0) >= 0;
            return (
              <View key={idx} style={styles.stockItem}>
                <Text style={styles.stockSymbol}>{s.symbol}</Text>
                <Text style={styles.stockPrice}>{s.price}</Text>
                <Text style={[styles.stockChange, { color: isPos ? '#10b981' : '#f43f5e' }]}>
                  {isPos ? `+${s.change}%` : `${s.change}%`}
                </Text>
              </View>
            );
          })}
          {stocks.length === 0 && (
            <Text style={styles.emptyText}>Market tickers offline.</Text>
          )}
        </View>
      </View>

      {/* 3. Tech News Feed */}
      <View style={[styles.sectionCard, { marginTop: 14 }]}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardIcon}>📰</Text>
          <Text style={styles.cardTitle}>Global Intelligence & Breaking Tech</Text>
        </View>

        <View style={styles.newsList}>
          {news.map((item: any, idx: number) => (
            <TouchableOpacity
              key={idx}
              style={styles.newsItem}
              onPress={() => item.url && Linking.openURL(item.url)}
              activeOpacity={0.75}
            >
              <Text style={styles.newsTitle} numberOfLines={2}>
                {item.title}
              </Text>
              <View style={styles.newsMeta}>
                <Text style={styles.newsSource}>{item.source || 'Tech Radar'}</Text>
                {item.time ? <Text style={styles.newsTime}>• {item.time}</Text> : null}
              </View>
            </TouchableOpacity>
          ))}
          {news.length === 0 && (
            <Text style={styles.emptyText}>No breaking headlines in feed.</Text>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#040508' },
  content: { paddingTop: 16 },
  center: {
    flex: 1,
    backgroundColor: '#040508',
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: { color: '#00f2fe', marginTop: 14, fontSize: 13, fontWeight: '600' },
  sectionCard: {
    backgroundColor: '#0d111b',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.12)',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  cardIcon: { fontSize: 20 },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#f8fafc' },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  cityInput: {
    flex: 1,
    backgroundColor: '#080a10',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#f8fafc',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  searchBtn: {
    backgroundColor: '#00f2fe',
    borderRadius: 10,
    paddingHorizontal: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchBtnText: { color: '#040508', fontWeight: '800', fontSize: 12 },
  weatherInfoBox: {
    backgroundColor: '#080a10',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#131826',
  },
  weatherTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  cityName: { fontSize: 18, fontWeight: '900', color: '#f8fafc' },
  weatherDesc: { fontSize: 12, color: '#38bdf8', marginTop: 2, fontWeight: '600' },
  tempText: { fontSize: 32, fontWeight: '900', color: '#00f2fe' },
  weatherDetailsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  weatherDetailPill: {
    flex: 1,
    backgroundColor: '#0d111b',
    borderRadius: 10,
    padding: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  wLabel: { fontSize: 9, color: '#64748b', fontWeight: '800', letterSpacing: 0.5 },
  wVal: { fontSize: 13, fontWeight: '800', color: '#f8fafc', marginTop: 2 },
  stocksGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  stockItem: {
    width: '48%',
    backgroundColor: '#080a10',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: '#131826',
  },
  stockSymbol: { fontSize: 12, fontWeight: '800', color: '#f8fafc' },
  stockPrice: { fontSize: 14, fontWeight: '700', color: '#cbd5e1', marginTop: 2 },
  stockChange: { fontSize: 11, fontWeight: '800', marginTop: 2 },
  newsList: { gap: 8 },
  newsItem: {
    backgroundColor: '#080a10',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#131826',
  },
  newsTitle: { fontSize: 13, fontWeight: '700', color: '#f8fafc', lineHeight: 18 },
  newsMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  newsSource: { fontSize: 10, color: '#38bdf8', fontWeight: '700' },
  newsTime: { fontSize: 10, color: '#64748b' },
  emptyText: { color: '#64748b', fontSize: 12, textAlign: 'center', paddingVertical: 10 },
});
