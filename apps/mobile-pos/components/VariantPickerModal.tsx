import { Modal, View, Text, TouchableOpacity, FlatList, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '../constants/theme';
import { formatKES } from '../lib/api';
import { variantIsOut, variantPrice, type ItemVariant, type PriceLevel } from '../lib/variants';

interface Props {
  item: { name: string; variants?: ItemVariant[] } | null;
  priceLevel: PriceLevel;
  onPick: (variant: ItemVariant) => void;
  onClose: () => void;
}

/**
 * Which size or colour is being sold. Each shows its price and, when it keeps its own count, how many are left. One
 * that is out can still be picked: the server applies the shop's oversell setting.
 */
export default function VariantPickerModal({ item, priceLevel, onPick, onClose }: Props) {
  return (
    <Modal visible={!!item} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Which one?</Text>
              <Text style={styles.subtitle} numberOfLines={1}>{item?.name}</Text>
            </View>
            <TouchableOpacity onPress={onClose} accessibilityLabel="Close" hitSlop={12}>
              <Ionicons name="close" size={24} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>
          <FlatList
            data={item?.variants ?? []}
            keyExtractor={(v) => v.id}
            numColumns={2}
            columnWrapperStyle={{ gap: 10 }}
            contentContainerStyle={{ gap: 10 }}
            renderItem={({ item: v }) => {
              const out = variantIsOut(v);
              return (
                <TouchableOpacity
                  style={[styles.option, out && styles.optionOut]}
                  onPress={() => onPick(v)}
                  accessibilityRole="button"
                  accessibilityLabel={`${v.name}, ${formatKES(variantPrice(v, priceLevel))}${v.trackStock ? `, ${out ? 'none left' : `${v.currentStock} in stock`}` : ''}`}
                >
                  <Text style={styles.optionName} numberOfLines={1}>{v.name}</Text>
                  <Text style={styles.optionPrice}>{formatKES(variantPrice(v, priceLevel))}</Text>
                  {v.trackStock ? (
                    <Text style={[styles.optionStock, { color: out ? Colors.error : Colors.success }]}>
                      {out ? 'None left' : `${v.currentStock} in stock`}
                    </Text>
                  ) : null}
                </TouchableOpacity>
              );
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 },
  sheet: { backgroundColor: Colors.card, borderRadius: 18, padding: 18, maxHeight: '80%' },
  header: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 14 },
  title: { fontSize: 18, fontWeight: '700', color: Colors.text },
  subtitle: { fontSize: 13, color: Colors.textSecondary, marginTop: 2 },
  option: { flex: 1, borderWidth: 2, borderColor: Colors.border, borderRadius: 12, padding: 12, minHeight: 72 },
  optionOut: { opacity: 0.65 },
  optionName: { fontSize: 15, fontWeight: '600', color: Colors.text },
  optionPrice: { fontSize: 14, fontWeight: '700', color: Colors.primary, marginTop: 4 },
  optionStock: { fontSize: 12, fontWeight: '600', marginTop: 2 },
});
