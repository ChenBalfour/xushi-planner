-- 去掉账号隔离：所有已认证用户（含匿名登录）读写同一份固定看板。
DROP POLICY IF EXISTS boards_select_own ON public.boards;
DROP POLICY IF EXISTS boards_insert_own ON public.boards;
DROP POLICY IF EXISTS boards_update_own ON public.boards;
DROP POLICY IF EXISTS boards_delete_own ON public.boards;

CREATE POLICY boards_shared_access ON public.boards
  FOR ALL TO authenticated
  USING (owner_id = 'xushi-shared')
  WITH CHECK (owner_id = 'xushi-shared');

CREATE OR REPLACE FUNCTION public.get_board(p_owner text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER AS $$
BEGIN
  IF p_owner <> 'xushi-shared' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  RETURN COALESCE((SELECT jsonb_build_object('revision', revision, 'items', items) FROM public.boards WHERE owner_id = p_owner), jsonb_build_object('revision', 0, 'items', '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.save_board(p_owner text, p_revision bigint, p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE v_revision bigint; v_items jsonb;
BEGIN
  IF p_owner <> 'xushi-shared' THEN RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501'; END IF;
  SELECT revision, items INTO v_revision, v_items FROM public.boards WHERE owner_id = p_owner FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.boards (owner_id, revision, items) VALUES (p_owner, p_revision + 1, p_items) RETURNING revision, items INTO v_revision, v_items;
  ELSIF v_revision <> p_revision THEN
    RETURN jsonb_build_object('conflict', true, 'revision', v_revision, 'items', v_items);
  ELSE
    UPDATE public.boards SET revision = p_revision + 1, items = p_items, updated_at = now() WHERE owner_id = p_owner RETURNING revision, items INTO v_revision, v_items;
  END IF;
  RETURN jsonb_build_object('conflict', false, 'revision', v_revision, 'items', v_items);
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_board(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_board(text, bigint, jsonb) TO authenticated;
