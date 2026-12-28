import { GeneratedConfig, RouterConfig } from '../../types/network';
import { generateFortinetConfig } from './fortinet';
import { generateHuaweiConfig } from './huawei';

export function generateRouterConfig(config: RouterConfig): GeneratedConfig {
  if (config.vendor === 'fortinet') {
    return generateFortinetConfig(config);
  }
  return generateHuaweiConfig(config);
}
