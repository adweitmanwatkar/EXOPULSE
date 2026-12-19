import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { ModelStatus } from '../types';

export function useModelStatus() {
  const [status, setStatus] = useState<ModelStatus | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .getModelStatus()
      .then((result) => {
        if (active) setStatus(result);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return { status, error };
}
