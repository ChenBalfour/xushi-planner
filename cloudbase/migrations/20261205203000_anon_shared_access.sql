GRANT SELECT, INSERT, UPDATE, DELETE ON public.boards TO anon;
DROP POLICY IF EXISTS boards_shared_access ON public.boards;
CREATE POLICY boards_shared_access ON public.boards FOR ALL TO anon, authenticated USING (owner_id = 'xushi-shared') WITH CHECK (owner_id = 'xushi-shared');
GRANT EXECUTE ON FUNCTION public.get_board(text) TO anon;
GRANT EXECUTE ON FUNCTION public.save_board(text, bigint, jsonb) TO anon;
