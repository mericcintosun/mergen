/** Whether this browser can keep a wallet that opens with the person's face, finger or code. */
import { useEffect, useState } from "react";
import { passkeySupport } from "@mergenpay/passkey/support";

/** True until the browser says that it cannot. One that does not say is worth a try. */
export function usePasskeys(): boolean {
  const [can, setCan] = useState(true);
  useEffect(() => {
    let left = false;
    void passkeySupport({ orSmart: true }).then((support) => {
      if (!left && support === "no") setCan(false);
    });
    return () => {
      left = true;
    };
  }, []);
  return can;
}
