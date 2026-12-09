// SPDX-License-Identifier: AGPL-3.0-only

import { useEffect } from 'react';
import { registerWeatherFxAttribution } from '../core/brandMark';
import { useIsDark } from './useIsDark';

export interface AttributionFooterProps {
  /**
   * Optional Falcon Technix commercial dual-license key for authorized white-label sites.
   * Under GNU AGPL-3.0 Section 7(b), attribution remains displayed without a verified commercial key.
   */
  commercialLicenseKey?: string | undefined;
  /** Optional theme override. Default: 'auto'. */
  theme?: 'dark' | 'light' | 'auto' | undefined;
}

/**
 * Enforced attribution badge required by AGPL-3.0 Section 7(b) notices.
 * Mounted inside a shared closed Shadow DOM pill; automatically mingles with
 * sister Falcon Technix packages (e.g. FalconReach) when installed together.
 */
export function AttributionFooter({
  commercialLicenseKey,
  theme = 'auto',
}: AttributionFooterProps = {}) {
  const autoDark = useIsDark();
  const isDark = theme === 'auto' ? autoDark : theme === 'dark';

  useEffect(() => {
    const handle = registerWeatherFxAttribution({
      commercialLicenseKey,
      isDark,
    });

    return () => {
      handle.unregister();
    };
  }, [commercialLicenseKey, isDark]);

  return null;
}
