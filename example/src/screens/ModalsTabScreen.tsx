import { Notifier, NotifierRoot } from 'react-native-notifier';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import Button from '../components/Button';
import { useNavigation } from '@react-navigation/native';
import { useState } from 'react';
import { useAppStore } from '../store';
import { isIos } from '../constants';

export const ModalsTabScreen = () => {
  const navigation = useNavigation<any>();
  const [isModalVisible, setModalVisible] = useState(false);
  const useRNScreensOverlay = useAppStore((state) => state.useRNScreensOverlay);
  const toggleUseRNScreensOverlay = useAppStore(
    (state) => state.toggleUseRNScreensOverlay
  );

  return (
    <>
      <ScrollView>
        <Button
          title="Open react-native Modal"
          onPress={() => setModalVisible(true)}
        />
        <Button
          title="Open native-stack modal"
          onPress={() => navigation.navigate('Modal')}
        />
        <Button
          title="Show Notification"
          onPress={() =>
            Notifier.showNotification({
              title: 'Notification above modal',
              description: `Currently useRNScreensOverlay is ${useRNScreensOverlay ? 'enabled' : 'disabled'}`,
            })
          }
        />
        {isIos && (
          <Button
            title="Toggle useRNScreensOverlay"
            onPress={toggleUseRNScreensOverlay}
          />
        )}
      </ScrollView>
      <Modal visible={isModalVisible}>
        <View style={styles.modalContainer}>
          <Text>
            NotifierRoot is rendered inside of the modal, so the notification
            should be visible above it!
          </Text>

          <Button
            title="Show notification"
            onPress={() =>
              Notifier.showNotification({
                title: 'Hello Modal!',
                description: 'Modal + Notifier = ❤️',
              })
            }
          />
          <Button title="Hide modal" onPress={() => setModalVisible(false)} />
        </View>
        <NotifierRoot />
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  modalContainer: {
    flex: 1,
    backgroundColor: 'white',
    justifyContent: 'center',
    borderRadius: 25,
    maxHeight: 500,
    paddingHorizontal: 30,
  },
});
