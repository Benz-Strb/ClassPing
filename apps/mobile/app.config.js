const { existsSync } = require('node:fs');

// ไฟล์จาก Firebase เก็บไว้ในเว็บ Expo ไม่อยู่ใน repo ไม่มีไฟล์แอปก็เปิดได้ แค่แจ้งเตือนไม่เด้ง
const LOCAL = './google-services.json';
module.exports = ({ config }) => {
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON ?? (existsSync(LOCAL) ? LOCAL : undefined);
  return googleServicesFile ? { ...config, android: { ...config.android, googleServicesFile } } : config;
};
