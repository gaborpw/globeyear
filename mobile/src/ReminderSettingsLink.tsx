// The way to Globeyear's page in iPhone's Settings, where notifications that were refused can be allowed again.
// Capacitor hands the address to iOS, whose own one this is (UIApplication.openNotificationSettingsURLString).
export const ReminderSettingsLink = () => (
  <p className="app-note" role="status">
    Notifications are off for Globeyear. <a href="app-settings:notifications">Open iPhone Settings</a> to allow them.
  </p>
);
