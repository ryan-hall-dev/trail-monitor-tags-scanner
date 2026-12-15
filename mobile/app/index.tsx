import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View } from 'react-native';

// Placeholder until the scanner tabs land (plan task 4a.2).
export default function PlaceholderHomeScreen() {
  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={styles.title}>
        Trail Monitor Tags
      </Text>
      <StatusBar style="dark" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFCF3',
  },
  title: {
    fontSize: 32,
    fontWeight: '700',
    color: '#06291F',
  },
});
