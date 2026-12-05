CREATE TABLE IF NOT EXISTS public.boards (
  owner_id   text        PRIMARY KEY DEFAULT auth.uid(),
  revision   bigint      NOT NULL DEFAULT 0,
  items      jsonb       NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.boards TO authenticated;
GRANT ALL ON public.boards TO service_role;

ALTER TABLE public.boards ENABLE ROW LEVEL SECURITY;

CREATE POLICY boards_select_own ON public.boards
  FOR SELECT TO authenticated USING (owner_id = auth.uid());
CREATE POLICY boards_insert_own ON public.boards
  FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
CREATE POLICY boards_update_own ON public.boards
  FOR UPDATE TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
CREATE POLICY boards_delete_own ON public.boards
  FOR DELETE TO authenticated USING (owner_id = auth.uid());

CREATE OR REPLACE FUNCTION public.get_board(p_owner text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT COALESCE(
    (SELECT jsonb_build_object('revision', revision, 'items', items)
       FROM public.boards WHERE owner_id = p_owner),
    jsonb_build_object('revision', 0, 'items', '[]'::jsonb)
  );
$$;

CREATE OR REPLACE FUNCTION public.save_board(p_owner text, p_revision bigint, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_revision bigint;
  v_items    jsonb;
BEGIN
  IF auth.uid() IS NULL OR p_owner <> auth.uid() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT revision, items INTO v_revision, v_items
    FROM public.boards WHERE owner_id = p_owner FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.boards (owner_id, revision, items)
      VALUES (p_owner, p_revision + 1, p_items)
      RETURNING revision, items INTO v_revision, v_items;
  ELSIF v_revision <> p_revision THEN
    RETURN jsonb_build_object('conflict', true, 'revision', v_revision, 'items', v_items);
  ELSE
    UPDATE public.boards
       SET revision = p_revision + 1, items = p_items, updated_at = now()
     WHERE owner_id = p_owner
      RETURNING revision, items INTO v_revision, v_items;
  END IF;

  RETURN jsonb_build_object('conflict', false, 'revision', v_revision, 'items', v_items);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_board(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_board(text, bigint, jsonb) TO authenticated;
