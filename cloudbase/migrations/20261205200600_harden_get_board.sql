CREATE OR REPLACE FUNCTION public.get_board(p_owner text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_owner <> auth.uid() THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN COALESCE(
    (SELECT jsonb_build_object('revision', revision, 'items', items)
       FROM public.boards WHERE owner_id = p_owner),
    jsonb_build_object('revision', 0, 'items', '[]'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_board(text) TO authenticated;
