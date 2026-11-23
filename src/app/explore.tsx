import { ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';

export default function WiringScreen() {
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <ThemedView style={styles.container}>
        <ThemedText type="title">Câblage ESP32</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          Pinout par défaut pour ESP32-WROOM-32. Vérifiez le modèle exact de votre carte avant de brancher.
        </ThemedText>

        <ThemedView type="backgroundElement" style={styles.group}>
          <ThemedText type="subtitle">Capteurs</ThemedText>
          <WiringRow pin="GPIO 27" item="Sortie PIR" />
          <WiringRow pin="GPIO 34" item="LDR extérieur + résistance 10 kΩ" />
          <WiringRow pin="GPIO 35" item="LDR lampe + résistance 10 kΩ" />
        </ThemedView>

        <ThemedView type="backgroundElement" style={styles.group}>
          <ThemedText type="subtitle">Sorties</ThemedText>
          <WiringRow pin="GPIO 25" item="LED blanche(s), avec résistance 220 Ω par LED" />
          <WiringRow pin="GPIO 26" item="Buzzer actif 3,3 V (optionnel)" />
        </ThemedView>

        <ThemedText type="small">
          Reliez toutes les masses (GND). Pour chaque LDR, branchez 3,3 V → LDR → jonction vers l’entrée ADC → résistance 10 kΩ → GND.
        </ThemedText>
        <ThemedText type="small">
          Le GPIO 25 commande une seule voie partagée. Deux LED doivent être montées en parallèle, chacune avec sa propre résistance. Ne branchez pas une lampe de puissance directement sur un GPIO.
        </ThemedText>
        <ThemedText type="small">
          Le programme est enregistré dans la mémoire flash du module. Après le flash MicroPython et le transfert des fichiers, il redémarre automatiquement à chaque mise sous tension; il faut donc une alimentation USB ou 5 V après avoir débranché l'ordinateur.
        </ThemedText>
      </ThemedView>
    </ScrollView>
  );
}

function WiringRow({ pin, item }: { pin: string; item: string }) {
  return (
    <View style={styles.row}>
      <ThemedText type="smallBold" style={styles.pin}>{pin}</ThemedText>
      <ThemedText type="small" style={styles.item}>{item}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    alignItems: 'center',
    padding: Spacing.four,
    paddingBottom: Spacing.six,
  },
  container: {
    maxWidth: MaxContentWidth,
    width: '100%',
    gap: Spacing.three,
  },
  group: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Spacing.two,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.three,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#66708555',
  },
  pin: {
    width: 88,
  },
  item: {
    flex: 1,
  },
});
