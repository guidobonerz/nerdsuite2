// runtime.js - the runtime of the BASIC compiler for the C64: routines in ACME source that the compiled
// program calls. The floating point arithmetic and the conversions are the BASIC ROM's (as with the
// compilers of the time: Austro-Speed, Blitz!); the strings, the control stack (FOR, GOSUB), the arrays,
// DATA, INPUT and the files are the runtime's own.
//
// Each routine is a chunk with the chunks it needs; the compiler takes only those its program uses.
//
// Zero page: ia ($fb/$fc) the integer accumulator and pointer, p2 ($fd/$fe) a pointer; $22-$25 are scratch
// between calls of the ROM (INDEX, as BASIC uses them).
// The memory of the runtime (rt_*) and the variables follow the program (the symbols of compile.js).

// the ROM: BASIC V2 and the KERNAL of the C64
const ADDR = {
  ERROR: 0xa437, AYINT: 0xb1aa, GIVAYF: 0xb391, GETADR: 0xb7f7, FSUB: 0xb850, FADD: 0xb867, LOG: 0xb9ea, FMULT: 0xba28,
  CONUPK: 0xba8c, FDIV: 0xbb0f, MOVFM: 0xbba2, MOVMF: 0xbbd4, SIGN: 0xbc2b, SGN: 0xbc39, FLOATU: 0xbc49, ABS: 0xbc58,
  FCOMP: 0xbc5b, INT: 0xbccc, FIN: 0xbcf3, FOUT: 0xbddd, SQR: 0xbf71, FPWRT: 0xbf7b, NEGOP: 0xbfb4, EXP: 0xbfed,
  RND: 0xe097, COS: 0xe264, SIN: 0xe26b, TAN: 0xe2b4, ATN: 0xe30e, OUTSPC: 0xab3b, CHRGOT: 0x0079,
  SETLFS: 0xffba, SETNAM: 0xffbd, OPEN: 0xffc0, CLOSE: 0xffc3, CHKIN: 0xffc6, CHKOUT: 0xffc9, CLRCHN: 0xffcc,
  CHRIN: 0xffcf, CHROUT: 0xffd2, STOP: 0xffe1, GETIN: 0xffe4, SETTIM: 0xffdb, RDTIM: 0xffde, PLOT: 0xfff0,
};
// as the operands of the source: $b867
export const ROM = Object.fromEntries(Object.entries(ADDR).map(([k, v]) => [k, "$" + v.toString(16)]));

// the error numbers of BASIC (the ROM prints ?... ERROR IN line)
export const ERR = { NEXT_WITHOUT_FOR: 10, SYNTAX: 11, RETURN_WITHOUT_GOSUB: 12, OUT_OF_DATA: 13, ILLEGAL_QUANTITY: 14,
  OUT_OF_MEMORY: 16, BAD_SUBSCRIPT: 18, STRING_TOO_LONG: 23 };

// PETSCII of a text of the runtime (capitals)
const pet = s => [...s].map(c => c.charCodeAt(0)).join(', ');

// the memory of the runtime: name -> size (not cleared by CLR)
export const STATE = {
  rt_sp: 1, rt_line0: 2, rt_y: 1, rt_t: 2, ap: 2, al_len: 1, al_end: 2, hp: 2, hstart: 2, hend: 2, hother: 2, hoend: 2,
  gc_len: 1, gc_t: 2, cl_l: 1, cl_x: 1, l_len: 1, csp: 1, cs: 192, fv: 2, frec: 2, nv: 2, nx_x: 1, jv: 2, sysv: 2,
  wait_a: 2, wait_m: 1, wait_x: 1, op_lf: 1, op_dev: 1, op_sa: 1, ch_lf: 1, in_file: 1, in_pos: 1, in_n: 1,
  dp: 2, dc: 2, rd_int: 1, vl_save: 2, d0: 1, d1: 1, d2: 1, e0: 1, e1: 1, e2: 1, dv: 1, mv: 1, ti_b0: 1, ti_b1: 1, tmpf: 5,
};

// the chunks: { deps: [...], code }
export const CHUNKS = {
  // --- start, end, CLR, RUN, the stop key
  init: { deps: ['clr'], code: `
rt_init:
  tsx
  stx rt_sp
  lda $39
  sta rt_line0
  lda $3a
  sta rt_line0+1
  lda #0
  sta $13
  jsr rt_clr
  jmp prog_start` },
  clr: { deps: ['restore'], code: `
; clear the variables, the strings and the control stack
rt_clr:
  lda #<vars_start
  sta $fd
  lda #>vars_start
  sta $fe
  ldy #0
rc_loop:
  lda $fe
  cmp #>vars_end
  bcc rc_zero
  bne rc_done
  lda $fd
  cmp #<vars_end
  bcs rc_done
rc_zero:
  tya
  sta ($fd),y
  inc $fd
  bne rc_loop
  inc $fe
  bne rc_loop
rc_done:
  lda #0
  sta csp
  lda #<heap_lo
  sta hp
  sta hstart
  lda #>heap_lo
  sta hp+1
  sta hstart+1
  lda #<heap_mid
  sta hend
  sta hother
  lda #>heap_mid
  sta hend+1
  sta hother+1
  lda #<heap_hi
  sta hoend
  lda #>heap_hi
  sta hoend+1
  jmp rt_restore` },
  end: { deps: [], code: `
; the end of the program: back to BASIC after the SYS (READY.)
rt_end:
  jsr ${ROM.CLRCHN}
  lda #0
  sta $13
  lda rt_line0
  sta $39
  lda rt_line0+1
  sta $3a
  ldx rt_sp
  txs
  rts` },
  run: { deps: ['clr'], code: `
rt_run:
  ldx rt_sp
  txs
  jsr rt_clr
  jmp prog_start` },
  stop: { deps: ['end', 'pz'], code: `
; RUN/STOP on a jump back, a NEXT, a STOP: BREAK IN line
rt_chkstop:
  jsr ${ROM.STOP}
  beq rt_stop
  rts
rt_stop:
  jsr ${ROM.CLRCHN}
  lda #13
  jsr ${ROM.CHROUT}
  lda #<rt_msg_break
  ldy #>rt_msg_break
  jsr rt_pz
  lda $39
  sta $63
  lda $3a
  sta $62
  ldx #$90
  sec
  jsr ${ROM.FLOATU}
  jsr ${ROM.FOUT}
  jsr rt_pz
  jmp rt_end
rt_msg_break: !byte ${pet('BREAK IN')}, 0` },
  err: { deps: [], code: `
rt_err_iq:
  ldx #${ERR.ILLEGAL_QUANTITY}
  jmp ${ROM.ERROR}
rt_err_mem:
  ldx #${ERR.OUT_OF_MEMORY}
  jmp ${ROM.ERROR}
rt_err_sub:
  ldx #${ERR.BAD_SUBSCRIPT}
  jmp ${ROM.ERROR}` },

  // --- output
  pz: { deps: [], code: `
; print the text at A/Y up to a 0 byte
rt_pz:
  sta $22
  sty $23
  ldy #0
pz_loop:
  lda ($22),y
  beq pz_done
  sty rt_y
  jsr ${ROM.CHROUT}
  ldy rt_y
  iny
  bne pz_loop
pz_done:
  rts` },
  prs: { deps: [], code: `
; print the string of sa
rt_prs:
  lda sa+1
  sta $22
  lda sa+2
  sta $23
  ldy #0
ps_loop:
  cpy sa
  beq ps_done
  lda ($22),y
  sty rt_y
  jsr ${ROM.CHROUT}
  ldy rt_y
  iny
  bne ps_loop
ps_done:
  rts` },
  prl: { deps: ['prs'], code: `
; print the text at A/Y: its length, then the characters
rt_prl:
  sta $22
  sty $23
  ldy #0
  lda ($22),y
  sta sa
  clc
  lda $22
  adc #1
  sta sa+1
  lda $23
  adc #0
  sta sa+2
  jmp rt_prs` },
  imul: { deps: [], code: `
; ti,x * ia -> ia (16 bits)
rt_imul:
  lda ia
  sta $22
  lda ia+1
  sta $23
  lda #0
  sta ia
  sta ia+1
  ldy #16
im_loop:
  asl ia
  rol ia+1
  asl $22
  rol $23
  bcc im_next
  clc
  lda ia
  adc ti,x
  sta ia
  lda ia+1
  adc ti+1,x
  sta ia+1
im_next:
  dey
  bne im_loop
  rts` },
  prn: { deps: ['pz'], code: `
; print the number of the FAC as BASIC does: " 12" or "-3", then a cursor right (a space to a file)
rt_prn:
  jsr ${ROM.FOUT}
  jsr rt_pz
  jmp ${ROM.OUTSPC}` },
  cr: { deps: [], code: `
rt_cr:
  lda #13
  jmp ${ROM.CHROUT}` },
  comma: { deps: [], code: `
; the comma of PRINT: on to the next column of ten
rt_comma:
  sec
  jsr ${ROM.PLOT}
  tya
  sec
cm_mod:
  sbc #10
  bcs cm_mod
  eor #$ff
  adc #1
  tax
cm_loop:
  jsr ${ROM.OUTSPC}
  dex
  bne cm_loop
  rts` },
  spc: { deps: [], code: `
; SPC(A)
rt_spc:
  tax
  beq sp_done
sp_loop:
  jsr ${ROM.OUTSPC}
  dex
  bne sp_loop
sp_done:
  rts` },
  tab: { deps: ['spc'], code: `
; TAB(A): to column A, when the cursor is left of it
rt_tab:
  sta rt_t
  sec
  jsr ${ROM.PLOT}
  sty rt_t+1
  lda rt_t
  sec
  sbc rt_t+1
  bcc tb_done
  jmp rt_spc
tb_done:
  rts` },

  // --- strings: the heap (two halves, copying garbage collection), the operations
  alloc: { deps: ['err'], code: `
; A bytes on the heap -> ap
rt_alloc:
  sta al_len
  jsr al_try
  bcc al_ok
  jsr rt_gc
  jsr al_try
  bcc al_ok
  jmp rt_err_mem
al_ok:
  lda hp
  sta ap
  lda hp+1
  sta ap+1
  lda al_end
  sta hp
  lda al_end+1
  sta hp+1
  rts
; carry clear: hp + al_len fits below hend
al_try:
  clc
  lda hp
  adc al_len
  sta al_end
  lda hp+1
  adc #0
  sta al_end+1
  lda hend
  cmp al_end
  lda hend+1
  sbc al_end+1
  bcc al_no
  clc
  rts
al_no:
  sec
  rts

; the garbage collection: the strings of the descriptors (str_lo .. str_hi) that lie in the half in use are
; copied to the other half, which is the one in use then
rt_gc:
  lda hother
  sta $24
  lda hother+1
  sta $25
  lda #<str_lo
  sta $fd
  lda #>str_lo
  sta $fe
gc_loop:
  lda $fd
  cmp #<str_hi
  lda $fe
  sbc #>str_hi
  bcc gc_body
  jmp gc_done
gc_body:
  ldy #0
  lda ($fd),y
  beq gc_next
  sta gc_len
  iny
  lda ($fd),y
  sta $22
  iny
  lda ($fd),y
  sta $23
  ; in [hstart, hend)?
  lda $22
  cmp hstart
  lda $23
  sbc hstart+1
  bcc gc_next
  lda $22
  cmp hend
  lda $23
  sbc hend+1
  bcs gc_next
  ; room in the other half?
  clc
  lda $24
  adc gc_len
  sta gc_t
  lda $25
  adc #0
  sta gc_t+1
  lda hoend
  cmp gc_t
  lda hoend+1
  sbc gc_t+1
  bcs gc_fit
  jmp rt_err_mem
gc_fit:
  ldy #0
gc_copy:
  lda ($22),y
  sta ($24),y
  iny
  cpy gc_len
  bne gc_copy
  ldy #1
  lda $24
  sta ($fd),y
  iny
  lda $25
  sta ($fd),y
  lda gc_t
  sta $24
  lda gc_t+1
  sta $25
gc_next:
  clc
  lda $fd
  adc #3
  sta $fd
  bcc gc_j
  inc $fe
gc_j:
  jmp gc_loop
gc_done:
  ; the halves change places
  ldx hstart
  ldy hstart+1
  lda hother
  sta hstart
  lda hother+1
  sta hstart+1
  stx hother
  sty hother+1
  ldx hend
  ldy hend+1
  lda hoend
  sta hend
  lda hoend+1
  sta hend+1
  stx hoend
  sty hoend+1
  lda $24
  sta hp
  lda $25
  sta hp+1
  rts` },
  sacopy: { deps: ['alloc'], code: `
; the string of sa onto the heap (INPUT: it lies in the buffer)
rt_sacopy:
  lda sa
  beq sc_done
  jsr rt_alloc
  lda sa+1
  sta $22
  lda sa+2
  sta $23
  lda ap
  sta $24
  sta sa+1
  lda ap+1
  sta $25
  sta sa+2
  ldy #0
sc_loop:
  lda ($22),y
  sta ($24),y
  iny
  cpy sa
  bne sc_loop
sc_done:
  rts` },
  cat: { deps: ['alloc'], code: `
; ts,x + sa -> sa
rt_cat:
  clc
  lda ts,x
  adc sa
  bcc ct_ok
  ldx #${ERR.STRING_TOO_LONG}
  jmp ${ROM.ERROR}
ct_ok:
  stx cl_x
  pha
  jsr rt_alloc
  ldx cl_x
  lda ts,x
  sta cl_l
  lda ts+1,x
  sta $22
  lda ts+2,x
  sta $23
  lda #0
  sta ts,x
  lda ap
  sta $24
  lda ap+1
  sta $25
  ldy #0
ct_left:
  cpy cl_l
  beq ct_right
  lda ($22),y
  sta ($24),y
  iny
  bne ct_left
ct_right:
  clc
  lda $24
  adc cl_l
  sta $24
  bcc ct_r0
  inc $25
ct_r0:
  lda sa+1
  sta $22
  lda sa+2
  sta $23
  ldy #0
ct_rloop:
  cpy sa
  beq ct_done
  lda ($22),y
  sta ($24),y
  iny
  bne ct_rloop
ct_done:
  pla
  sta sa
  lda ap
  sta sa+1
  lda ap+1
  sta sa+2
  rts` },
  scmp: { deps: [], code: `
; compare ts,x (left) with sa (right): A = the sign of right - left (0, 1, $ff)
rt_scmp:
  lda ts,x
  sta l_len
  lda ts+1,x
  sta $22
  lda ts+2,x
  sta $23
  lda #0
  sta ts,x
  lda sa+1
  sta $24
  lda sa+2
  sta $25
  ldy #0
sm_loop:
  cpy l_len
  beq sm_lend
  cpy sa
  beq sm_less
  lda ($24),y
  cmp ($22),y
  bne sm_diff
  iny
  bne sm_loop
sm_lend:
  cpy sa
  beq sm_eq
sm_more:
  lda #1
  rts
sm_diff:
  bcs sm_more
sm_less:
  lda #$ff
  rts
sm_eq:
  lda #0
  rts` },
  left: { deps: [], code: `
; LEFT$(ts,x ; A)
rt_left:
  sta rt_t
  lda ts,x
  cmp rt_t
  bcc lf_l
  lda rt_t
lf_l:
  sta sa
  lda ts+1,x
  sta sa+1
  lda ts+2,x
  sta sa+2
  lda #0
  sta ts,x
  rts` },
  right: { deps: [], code: `
; RIGHT$(ts,x ; A)
rt_right:
  sta rt_t
  lda ts,x
  cmp rt_t
  bcs rg_n
  sta rt_t
rg_n:
  lda rt_t
  sta sa
  ; ptr + len - n
  lda ts,x
  sec
  sbc rt_t
  clc
  adc ts+1,x
  sta sa+1
  lda ts+2,x
  adc #0
  sta sa+2
  lda #0
  sta ts,x
  rts` },
  mid: { deps: ['err'], code: `
; MID$(ts,x ; ti,y the position ; A the length, 255: the rest)
rt_mid:
  sta rt_t
  lda ti+1,y
  bne md_iq
  lda ti,y
  beq md_iq
  sec
  sbc #1
  sta rt_t+1
  ; position beyond the end: ""
  lda ts,x
  cmp rt_t+1
  beq md_empty
  bcc md_empty
  sec
  sbc rt_t+1
  cmp rt_t
  bcs md_n
  sta rt_t
md_n:
  lda rt_t
  sta sa
  clc
  lda ts+1,x
  adc rt_t+1
  sta sa+1
  lda ts+2,x
  adc #0
  sta sa+2
  lda #0
  sta ts,x
  rts
md_empty:
  lda #0
  sta sa
  sta ts,x
  rts
md_iq:
  jmp rt_err_iq` },
  asc: { deps: ['err'], code: `
rt_asc:
  lda sa
  bne as_ok
  jmp rt_err_iq
as_ok:
  lda sa+1
  sta $22
  lda sa+2
  sta $23
  ldy #0
  lda ($22),y
  sta ia
  sty ia+1
  rts` },
  chr: { deps: [], code: `
; CHR$(A): a string of the table of the 256 characters
rt_chr:
  clc
  adc #<rt_chrtab
  sta sa+1
  lda #>rt_chrtab
  adc #0
  sta sa+2
  lda #1
  sta sa
  rts` },
  strs: { deps: ['alloc'], code: `
; STR$ of the FAC
rt_strs:
  jsr ${ROM.FOUT}
  ldy #0
sr_len:
  lda $0100,y
  beq sr_have
  iny
  bne sr_len
sr_have:
  sty sa
  tya
  jsr rt_alloc
  lda ap
  sta $24
  sta sa+1
  lda ap+1
  sta $25
  sta sa+2
  ldy #0
sr_copy:
  cpy sa
  beq sr_done
  lda $0100,y
  sta ($24),y
  iny
  bne sr_copy
sr_done:
  rts` },
  val: { deps: [], code: `
; VAL of sa -> FAC (as the ROM's VAL: a 0 after the string while FIN reads it)
rt_val:
  lda sa
  bne vl_some
  sta $61
  sta $66
  rts
vl_some:
  lda $7a
  sta vl_save
  lda $7b
  sta vl_save+1
  lda sa+1
  sta $7a
  clc
  adc sa
  sta $24
  lda sa+2
  sta $7b
  adc #0
  sta $25
  ldy #0
  lda ($24),y
  pha
  tya
  sta ($24),y
  jsr ${ROM.CHRGOT}
  jsr ${ROM.FIN}
  pla
  ldy #0
  sta ($24),y
  lda vl_save
  sta $7a
  lda vl_save+1
  sta $7b
  rts` },
  ti: { deps: [], code: `
; TI: the jiffies as a number
rt_ti:
  jsr ${ROM.RDTIM}
  sta ti_b0
  stx ti_b1
  lda #0
  jsr ${ROM.GIVAYF}
  lda #<rt_k256
  ldy #>rt_k256
  jsr ${ROM.FMULT}
  lda ti_b1
  jsr ti_add
  lda #<rt_k256
  ldy #>rt_k256
  jsr ${ROM.FMULT}
  lda ti_b0
ti_add:
  pha
  ldx #<tmpf
  ldy #>tmpf
  jsr ${ROM.MOVMF}
  pla
  tay
  lda #0
  jsr ${ROM.GIVAYF}
  lda #<tmpf
  ldy #>tmpf
  jmp ${ROM.FADD}
rt_k256: !byte $89, $00, $00, $00, $00` },
  div24: { deps: [], code: `
; d0..d2 / A -> d0..d2, the remainder in A
rt_div24:
  sta dv
  lda #0
  ldx #24
dv_loop:
  asl d0
  rol d1
  rol d2
  rol
  cmp dv
  bcc dv_next
  sbc dv
  inc d0
dv_next:
  dex
  bne dv_loop
  rts` },
  tis: { deps: ['alloc', 'div24'], code: `
; TI$: "hhmmss" of the jiffies
rt_tis:
  jsr ${ROM.RDTIM}
  sta d0
  stx d1
  sty d2
  lda #60
  jsr rt_div24
  lda #6
  jsr rt_alloc
  lda ap
  sta $24
  sta sa+1
  lda ap+1
  sta $25
  sta sa+2
  lda #6
  sta sa
  ldy #5
  jsr ts_pair
  jsr ts_pair
  lda d0
  jmp ts_two
ts_pair:
  lda #60
  jsr rt_div24
ts_two:
  ; A (0..99) as two digits at y-1, y
  ldx #$2f
  sec
ts_ten:
  inx
  sbc #10
  bcs ts_ten
  adc #$3a
  sta ($24),y
  dey
  txa
  sta ($24),y
  dey
  rts` },
  setti: { deps: ['err'], code: `
; TI$ = sa: six digits
rt_setti:
  lda sa
  cmp #6
  bne st_iq
  lda sa+1
  sta $22
  lda sa+2
  sta $23
  lda #0
  sta d0
  sta d1
  sta d2
  ldy #0
st_loop:
  lda st_radix,y
  jsr rt_mul24
  lda ($22),y
  sec
  sbc #$30
  cmp #10
  bcs st_iq
  clc
  adc d0
  sta d0
  bcc st_next
  inc d1
  bne st_next
  inc d2
st_next:
  iny
  cpy #6
  bne st_loop
  lda #60
  jsr rt_mul24
  lda d0
  ldx d1
  ldy d2
  jmp ${ROM.SETTIM}
st_iq:
  jmp rt_err_iq
st_radix: !byte 1, 10, 6, 10, 6, 10
; d0..d2 * A
rt_mul24:
  sta mv
  lda d0
  sta e0
  lda d1
  sta e1
  lda d2
  sta e2
  lda #0
  sta d0
  sta d1
  sta d2
ml_loop:
  lda mv
  beq ml_done
  clc
  lda d0
  adc e0
  sta d0
  lda d1
  adc e1
  sta d1
  lda d2
  adc e2
  sta d2
  dec mv
  jmp ml_loop
ml_done:
  rts` },

  // --- numbers
  icmp: { deps: [], code: `
; compare ti,x (left) with ia (right), signed: A = the sign of right - left
rt_icmp:
  lda ia+1
  cmp ti+1,x
  bne ic_hi
  lda ia
  cmp ti,x
  beq ic_eq
  bcs ic_gt
ic_lt:
  lda #$ff
  rts
ic_eq:
  lda #0
  rts
ic_hi:
  sec
  sbc ti+1,x
  bvc ic_v
  eor #$80
ic_v:
  bmi ic_lt
ic_gt:
  lda #1
  rts` },
  usr: { deps: [], code: `
rt_usr:
  jmp ($0311)` },
  fre: { deps: [], code: `
; FRE: the bytes free for strings (signed, as BASIC's)
rt_fre:
  sec
  lda hend
  sbc hp
  sta ia
  lda hend+1
  sbc hp+1
  sta ia+1
  rts` },
  aidx: { deps: ['err'], code: `
; the address of an array element: A/Y its descriptor (the base, the size of an element, the number of
; dimensions, the dimensions), the indices in ti from X on -> ia
rt_aidx:
  sta $22
  sty $23
  stx cl_x
  lda #0
  sta $24
  sta $25
  ldy #3
  lda ($22),y
  sta cl_l
  iny
ax_dim:
  ; the index: ti,x <= the dimension?
  ldx cl_x
  lda ($22),y
  cmp ti,x
  iny
  lda ($22),y
  sbc ti+1,x
  bcs ax_ok
  jmp rt_err_sub
ax_ok:
  ; $24 = $24 * (dimension + 1) + index
  dey
  lda ($22),y
  clc
  adc #1
  sta rt_t
  iny
  lda ($22),y
  adc #0
  sta rt_t+1
  iny
  sty rt_y
  jsr ax_mul
  ldx cl_x
  clc
  lda $24
  adc ti,x
  sta $24
  lda $25
  adc ti+1,x
  sta $25
  inx
  inx
  stx cl_x
  ldy rt_y
  dec cl_l
  bne ax_dim
  ; * the size of an element + the base
  ldy #2
  lda ($22),y
  sta rt_t
  lda #0
  sta rt_t+1
  jsr ax_mul
  ldy #0
  clc
  lda ($22),y
  adc $24
  sta ia
  iny
  lda ($22),y
  adc $25
  sta ia+1
  rts
; $24/$25 * rt_t -> $24/$25 (16 bits)
ax_mul:
  lda $24
  sta $fd
  lda $25
  sta $fe
  lda #0
  sta $24
  sta $25
  ldx #16
am_loop:
  asl $24
  rol $25
  asl rt_t
  rol rt_t+1
  bcc am_next
  clc
  lda $24
  adc $fd
  sta $24
  lda $25
  adc $fe
  sta $25
am_next:
  dex
  bne am_loop
  rts` },

  // --- the control stack: FOR and GOSUB entries of 3 bytes (1: FOR and its record, 2: GOSUB and the return)
  gosub: { deps: ['err'], code: `
rt_gosub:
  ldx csp
  cpx #190
  bcc gs_ok
  jmp rt_err_mem
gs_ok:
  sta cs+1,x
  tya
  sta cs+2,x
  lda #2
  sta cs,x
  inx
  inx
  inx
  stx csp
  rts
rt_return:
  ldx csp
  bne rt_r1
  ldx #${ERR.RETURN_WITHOUT_GOSUB}
  jmp ${ROM.ERROR}
rt_r1:
  dex
  dex
  dex
  stx csp
  lda cs,x
  cmp #2
  bne rt_return
  lda cs+1,x
  sta jv
  lda cs+2,x
  sta jv+1
  jmp (jv)` },
  for: { deps: ['err'], code: `
; FOR: A/Y its record (0: the variable, 2: the limit, 7: the step, 12: the sign of the step, 13: the loop)
rt_for:
  sta $22
  sty $23
  ldy #0
  lda ($22),y
  sta fv
  iny
  lda ($22),y
  sta fv+1
  ; a FOR of the same variable on the stack goes, with what is above it
  ldx csp
rf_loop:
  cpx #0
  beq rf_push
  dex
  dex
  dex
  lda cs,x
  cmp #1
  bne rf_push
  lda cs+1,x
  sta $24
  lda cs+2,x
  sta $25
  ldy #0
  lda ($24),y
  cmp fv
  bne rf_loop
  iny
  lda ($24),y
  cmp fv+1
  bne rf_loop
  stx csp
rf_push:
  ldx csp
  cpx #190
  bcc rf_ok
  jmp rt_err_mem
rf_ok:
  lda #1
  sta cs,x
  lda $22
  sta cs+1,x
  lda $23
  sta cs+2,x
  inx
  inx
  inx
  stx csp
  rts` },
  next: { deps: ['stop'], code: `
; NEXT: A/Y the variable, 0: the innermost FOR
rt_next:
  sta fv
  sty fv+1
rn_loop:
  ldx csp
  bne rn_some
rn_err:
  ldx #${ERR.NEXT_WITHOUT_FOR}
  jmp ${ROM.ERROR}
rn_some:
  dex
  dex
  dex
  lda cs,x
  cmp #1
  bne rn_err
  lda cs+1,x
  sta frec
  sta $22
  lda cs+2,x
  sta frec+1
  sta $23
  lda fv
  ora fv+1
  beq rn_found
  ldy #0
  lda ($22),y
  cmp fv
  bne rn_pop
  iny
  lda ($22),y
  cmp fv+1
  beq rn_found
rn_pop:
  stx csp
  jmp rn_loop
rn_found:
  stx nx_x
  ldy #0
  lda ($22),y
  sta nv
  iny
  lda ($22),y
  sta nv+1
  ; the variable + the step
  lda nv
  ldy nv+1
  jsr ${ROM.MOVFM}
  clc
  lda frec
  adc #7
  pha
  lda frec+1
  adc #0
  tay
  pla
  jsr ${ROM.FADD}
  ldx nv
  ldy nv+1
  jsr ${ROM.MOVMF}
  ; beyond the limit?
  clc
  lda frec
  adc #2
  pha
  lda frec+1
  adc #0
  tay
  pla
  jsr ${ROM.FCOMP}
  sta rt_t
  lda frec
  sta $22
  lda frec+1
  sta $23
  ldy #12
  lda ($22),y
  cmp rt_t
  beq rn_done
  ; again: the entry stays
  ldx nx_x
  inx
  inx
  inx
  stx csp
  jsr ${ROM.STOP}
  bne rn_go
  jmp rt_stop
rn_go:
  pla
  pla
  ldy #13
  lda ($22),y
  sta jv
  iny
  lda ($22),y
  sta jv+1
  jmp (jv)
rn_done:
  ldx nx_x
  stx csp
  rts` },

  // --- DATA
  restore: { deps: [], code: `
rt_restore:
  lda #<rt_data
  sta dp
  lda #>rt_data
  sta dp+1
  lda #<rt_data_n
  sta dc
  lda #>rt_data_n
  sta dc+1
  rts` },
  read: { deps: [], code: `
; the next DATA item -> sa (text: its length, then the characters), or ia (a whole number: $fe and a
; byte, or $ff and two bytes; rd_int tells)
rt_read:
  lda dc
  ora dc+1
  bne rd_ok
  ldx #${ERR.OUT_OF_DATA}
  jmp ${ROM.ERROR}
rd_ok:
  lda dc
  bne rd_dec
  dec dc+1
rd_dec:
  dec dc
  lda dp
  sta $22
  lda dp+1
  sta $23
  ldy #0
  lda ($22),y
  cmp #$fe
  bcc rd_text
  iny
  lda ($22),y
  sta ia
  lda #0
  sta ia+1
  ldx #2
  lda ($22),y
  dey
  lda ($22),y
  cmp #$ff
  bne rd_byte
  ldy #2
  lda ($22),y
  sta ia+1
  inx
rd_byte:
  lda #1
  sta rd_int
  txa
  clc
  adc dp
  sta dp
  bcc rd_done
  inc dp+1
  rts
rd_text:
  sta sa
  lda #0
  sta rd_int
  lda sa
  sec
  lda dp
  adc #0
  sta sa+1
  lda dp+1
  adc #0
  sta sa+2
  ; dp += len + 1
  sec
  lda dp
  adc sa
  sta dp
  bcc rd_done
  inc dp+1
rd_done:
  rts` },
  rdnum: { deps: ['read', 'val'], code: `
; the item read as a number -> FAC
rt_rdnum:
  lda rd_int
  bne rn_int
  jmp rt_val
rn_int:
  ldy ia
  lda ia+1
  jmp ${ROM.GIVAYF}` },
  rdstr: { deps: ['read', 'strs'], code: `
; the item read as a string -> sa
rt_rdstr:
  lda rd_int
  beq rs_done
  ldy ia
  lda ia+1
  jsr ${ROM.GIVAYF}
  jmp rt_strs
rs_done:
  rts` },

  // --- input
  input: { deps: ['pz'], code: `
; read a line into $0200 (the keyboard, or the file of CHKIN)
rt_readln:
  ldx #0
rl_loop:
  stx rt_y
  jsr ${ROM.CHRIN}
  ldx rt_y
  cmp #13
  beq rl_end
  cpx #88
  bcs rl_more
  sta $0200,x
  inx
rl_more:
  lda in_file
  beq rl_loop
  lda $90
  beq rl_loop
rl_end:
  lda #0
  sta $0200,x
  sta in_pos
  lda in_file
  bne rl_done
  lda #13
  jsr ${ROM.CHROUT}
rl_done:
  rts
; INPUT: "? " and the line (the prompt is printed before)
rt_inbegin:
  lda #0
  sta in_n
  lda in_file
  bne ib_file
  lda #<in_q
  ldy #>in_q
  jsr rt_pz
ib_file:
  jmp rt_readln
; the next field of the line -> sa (none left: ?? and another line)
rt_infield:
  ldx in_pos
  lda $0200,x
  bne if_have
  lda in_n
  beq if_have
  lda in_file
  bne if_file
  lda #<in_qq
  ldy #>in_qq
  jsr rt_pz
if_file:
  jsr rt_readln
  ldx in_pos
if_have:
  inc in_n
if_skip:
  lda $0200,x
  cmp #$20
  bne if_start
  inx
  bne if_skip
if_start:
  cmp #$22
  beq if_quoted
  stx rt_t
if_plain:
  lda $0200,x
  beq if_end
  cmp #$2c
  beq if_end
  inx
  bne if_plain
if_quoted:
  inx
  stx rt_t
if_q:
  lda $0200,x
  beq if_end
  cmp #$22
  beq if_qend
  inx
  bne if_q
if_qend:
  txa
  sec
  sbc rt_t
  sta sa
  inx
if_tocomma:
  lda $0200,x
  beq if_set
  cmp #$2c
  beq if_set
  inx
  bne if_tocomma
if_end:
  txa
  sec
  sbc rt_t
  sta sa
if_set:
  lda $0200,x
  beq if_noc
  inx
if_noc:
  stx in_pos
  lda rt_t
  sta sa+1
  lda #$02
  sta sa+2
  rts
; the end of an INPUT: ?EXTRA IGNORED
rt_inend:
  lda in_file
  bne ie_file
  ldx in_pos
  lda $0200,x
  beq ie_done
  lda #<in_extra
  ldy #>in_extra
  jmp rt_pz
ie_file:
  lda #0
  sta in_file
  jmp ${ROM.CLRCHN}
ie_done:
  rts
in_q: !byte ${pet('? ')}, 0
in_qq: !byte ${pet('?? ')}, 0
in_extra: !byte ${pet('?EXTRA IGNORED')}, 13, 0` },
  get: { deps: ['chr'], code: `
; GET: a key or "" -> sa
rt_get:
  jsr ${ROM.GETIN}
  cmp #0
  bne gt_key
  sta sa
  rts
gt_key:
  jmp rt_chr` },

  // --- the machine
  sys: { deps: [], code: `
; SYS ia: A, X, Y and the status from $030c-$030f, and back there
rt_sys:
  lda ia
  sta sysv
  lda ia+1
  sta sysv+1
  lda $030f
  pha
  lda $030c
  ldx $030d
  ldy $030e
  plp
  jsr sy_go
  php
  sta $030c
  stx $030d
  sty $030e
  pla
  sta $030f
  rts
sy_go:
  jmp (sysv)` },
  wait: { deps: [], code: `
rt_wait:
  lda wait_a
  sta $22
  lda wait_a+1
  sta $23
  ldy #0
wt_loop:
  lda ($22),y
  eor wait_x
  and wait_m
  beq wt_loop
  rts` },
  files: { deps: [], code: `
; OPEN op_lf, op_dev, op_sa, sa
rt_open:
  lda sa
  ldx sa+1
  ldy sa+2
  jsr ${ROM.SETNAM}
  lda op_lf
  ldx op_dev
  ldy op_sa
  jsr ${ROM.SETLFS}
  jsr ${ROM.OPEN}
  bcs fl_err
  rts
; PRINT#, CMD: the output to file X
rt_chkout:
  stx ch_lf
  jsr ${ROM.CHKOUT}
  bcs fl_err
  lda ch_lf
  sta $13
  rts
; INPUT#, GET#: the input from file X
rt_chkin:
  stx ch_lf
  jsr ${ROM.CHKIN}
  bcs fl_err
  lda #1
  sta in_file
  rts
rt_clrch:
  jsr ${ROM.CLRCHN}
  lda #0
  sta $13
  sta in_file
  rts
rt_close:
  jmp ${ROM.CLOSE}
fl_err:
  tax
  jmp ${ROM.ERROR}` },
};

// the chunks a list needs, with their dependencies, in a stable order
export function closure(names) {
  const out = new Set();
  const add = n => {
    if (out.has(n)) return;
    const c = CHUNKS[n];
    if (!c) throw new Error(`no runtime chunk ${n}`);
    out.add(n);
    c.deps.forEach(add);
  };
  names.forEach(add);
  return Object.keys(CHUNKS).filter(n => out.has(n));
}
