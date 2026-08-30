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
        <ActivityIndicator size="large" color="#fff" />
        <Text style={styles.loadingText}>Fetching Realtime Live Pulse...</Text>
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
          tintColor="#fff"
        />
      }
    >
      {/* 1. Weather Card */}
      <View style={styles.sectionCard}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardIcon}>🌦️</Text>
          <Text style={styles.cardTitle}>Weather Forecast</Text>
        </View>

        <View style={styles.searchRow}>
          <TextInput
            style={styles.cityInput}
            placeholder="Search city (e.g. Mumbai, London)..."
            placeholderTextColor="#666"
            value={cityInput}
            onChangeText={setCityInput}
            onSubmitEditing={handleCitySearch}
          />
          <TouchableOpacity style={styles.searchBtn} onPress={handleCitySearch}>
            <Text style={styles.searchBtnText}>Search</Text>
          </TouchableOpacity>
        </View>

        {weather ? (
          <View style={styles.weatherBox}>
            <View style={{ flex: 1 }}>
              <Text style={styles.weatherCity}>{weather.city || city}</Text>
              <Text style={styles.weatherCondition}>{weather.condition || 'Clear'}</Text>
            </View>
            <Text style={styles.weatherTemp}>
              {weather.temperature != null ? `${weather.temperature}°C` : '--'}
            </Text>
          </View>
        ) : (
          <Text style={styles.emptyNotice}>No weather data available</Text>
        )}
      </View>

      {/* 2. Top News Headlines */}
      <View style={styles.sectionCard}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardIcon}>📰</Text>
          <Text style={styles.cardTitle}>Top Headlines</Text>
        </View>

        <View style={styles.newsList}>
          {news.length > 0 ? (
            news.slice(0, 6).map((item: any, idx: number) => (
              <TouchableOpacity
                key={idx}
                style={styles.newsItem}
                activeOpacity={0.8}
                onPress={() => item.url && Linking.openURL(item.url)}
              >
                <Text style={styles.newsHeadline} numberOfLines={2}>
                  {item.title}
                </Text>
                <View style={styles.newsMetaRow}>
                  <Text style={styles.newsSource}>{item.source || 'News'}</Text>
                  {item.url ? <Text style={styles.newsLink}>Read ↗</Text> : null}
                </View>
              </TouchableOpacity>
            ))
          ) : (
            <Text style={styles.emptyNotice}>No headlines loaded</Text>
          )}
        </View>
      </View>

      {/* 3. Financial Markets */}
      <View style={styles.sectionCard}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardIcon}>📈</Text>
          <Text style={styles.cardTitle}>Market Pulse (NSE / BSE)</Text>
        </View>

        <View style={styles.stocksGrid}>
          {stocks.length > 0 ? (
            stocks.map((s: any, idx: number) => {
              const isPositive = (s.change || 0) >= 0;
              return (
                <View key={idx} style={styles.stockCard}>
                  <Text style={styles.stockSymbol}>{s.symbol || s.name}</Text>
                  <Text style={styles.stockPrice}>
                    {s.price != null ? `₹${s.price.toLocaleString()}` : '--'}
                  </Text>
                  <Text
                    style={[
                      styles.stockChange,
                      { color: isPositive ? '#4ade80' : '#f87171' },
                    ]}
                  >
                    {isPositive ? '▲' : '▼'} {s.changePercent != null ? `${s.changePercent}%` : '--'}
                  </Text>
                </View>
              );
            })
          ) : (
            <Text style={styles.emptyNotice}>Market pulse active during market hours</Text>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0b0f' },
  content: { paddingTop: 16, gap: 16 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: '#888', marginTop: 12, fontSize: 13 },
  sectionCard: {
    backgroundColor: '#14141c',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#20202c',
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  cardIcon: { fontSize: 22 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#fff' },
  searchRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  cityInput: {
    flex: 1,
    backgroundColor: '#0d0d12',
    color: '#fff',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#222230',
  },
  searchBtn: {
    backgroundColor: '#fff',
    paddingHorizontal: 14,
    borderRadius: 10,
    justifyContent: 'center',
  },
  searchBtnText: { color: '#000', fontWeight: '700', fontSize: 12 },
  weatherBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1a1a24',
    borderRadius: 14,
    padding: 16,
  },
  weatherCity: { fontSize: 18, fontWeight: '700', color: '#fff' },
  weatherCondition: { fontSize: 13, color: '#888', marginTop: 2 },
  weatherTemp: { fontSize: 32, fontWeight: '800', color: '#fff' },
  newsList: { gap: 10 },
  newsItem: {
    backgroundColor: '#181822',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#222230',
  },
  newsHeadline: { fontSize: 13, fontWeight: '600', color: '#eee', lineHeight: 18, marginBottom: 6 },
  newsMetaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  newsSource: { fontSize: 11, color: '#888' },
  newsLink: { fontSize: 11, color: '#3b82f6', fontWeight: '600' },
  stocksGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stockCard: {
    flex: 1,
    minWidth: '45%',
    backgroundColor: '#181822',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#222230',
  },
  stockSymbol: { fontSize: 13, fontWeight: '700', color: '#fff', marginBottom: 2 },
  stockPrice: { fontSize: 16, fontWeight: '700', color: '#ddd' },
  stockChange: { fontSize: 12, fontWeight: '600', marginTop: 4 },
  emptyNotice: { color: '#666', fontSize: 12, textAlign: 'center', paddingVertical: 10 },
});
