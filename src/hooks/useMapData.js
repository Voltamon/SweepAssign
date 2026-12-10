import { useEffect, useState } from "react";
import { loadAllMapData } from "../services/dataService.js";

export function useMapData() {
  const [state, setState] = useState({
    loading: true,
    error: null,
    style: null,
    dataset: null,
  });

  useEffect(() => {
    let cancelled = false;

    loadAllMapData()
      .then(({ style, dataset }) => {
        if (!cancelled) {
          setState({ loading: false, error: null, style, dataset });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setState({
            loading: false,
            error: err.message || "Failed to load map data",
            style: null,
            dataset: null,
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
