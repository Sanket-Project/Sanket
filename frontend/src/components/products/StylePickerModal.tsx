import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { productsApi } from "@/api/products";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { getErrorMessage } from "@/utils/errors";
import { isCatchAll, styleNoun } from "@/utils/catalog";

/** Move one SKU into another style. "Imported items" is never offered. */
export function StylePickerModal({ skuId, currentProductId, open, onClose }: {
  skuId: string;
  currentProductId: string;
  open: boolean;
  onClose: () => void;
}) {
  const industry = useWorkspaceIndustry();
  const noun = styleNoun(industry);
  const qc = useQueryClient();
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const products = useQuery({ queryKey: ["products", "list", "all"], queryFn: productsApi.listAll, enabled: open });
  const options = (products.data ?? [])
    .filter((p) => !isCatchAll(p) && p.id !== currentProductId)
    .map((p) => ({ value: p.id, label: p.name }));
  const move = useMutation({
    mutationFn: () => productsApi.organize([{ product_id: target, sku_ids: [skuId] }]),
    onSuccess: () => {
      toast.success(`Moved to another ${noun}`);
      qc.invalidateQueries({ queryKey: ["sku", skuId] });
      qc.invalidateQueries({ queryKey: ["skus"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["product"] });
      onClose();
    },
    onError: (e) => setError(getErrorMessage(e, "Could not move this item")),
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Change ${noun}`}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button disabled={!target} loading={move.isPending} onClick={() => { setError(null); move.mutate(); }}>Move</Button>
      </>}
    >
      <SearchableSelect
        label={`${noun[0].toUpperCase()}${noun.slice(1)}`}
        value={target}
        options={options}
        onChange={setTarget}
        loading={products.isPending}
      />
      {error && <p role="alert" className="mt-2 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
    </Modal>
  );
}
