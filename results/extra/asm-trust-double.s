+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1f4
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1e0
+0x24: ldr w29, [x1, #0x18]
+0x28: add x0, x27, x29, lsl #3
+0x2c: ldr w14, [x0, #0xc]  ; implicit exception: dispatches to +0x1c0
+0x30: sub w13, w14, #1
+0x34: movi d16, #0000000000000000
+0x38: cbz w14, #+0x1b8
+0x3c: cmp w13, w14
+0x40: b.hs #+0x1a0
+0x44: ldr x10, [x0, #0x10]
+0x48: lsr x11, x10, #0x21
+0x4c: eor x10, x11, x10
+0x50: mov x1, #0x8ccd
+0x54: movk x1, #0xed55, lsl #16
+0x58: movk x1, #0xafd7, lsl #32
+0x5c: movk x1, #0xff51, lsl #48
+0x60: mul x10, x10, x1
+0x64: lsr x11, x10, #0x21
+0x68: eor x10, x11, x10
+0x6c: mov x17, #0xec53
+0x70: movk x17, #0x1a85, lsl #16
+0x74: movk x17, #0xb9fe, lsl #32
+0x78: movk x17, #0xc4ce, lsl #48
+0x7c: mul x10, x10, x17
+0x80: lsr x11, x10, #0x21
+0x84: eor x10, x11, x10
+0x88: scvtf d17, x10
+0x8c: fmul d17, d17, d16
+0x90: mov w16, #1
+0x94: fadd d0, d17, d16
+0x98: cmp w13, #1
+0x9c: b.le #+0x140
+0xa0: mov w11, #0x7d0
+0xa4: sub w12, w14, w16
+0xa8: cmp w13, w16
+0xac: sub w10, w12, #1
+0xb0: csel w10, wzr, w10, lt
+0xb4: cmp w10, #0x7d0
+0xb8: csel w10, w11, w10, hi
+0xbc: add w3, w10, w16
+0xc0: add x10, x0, w16, sxtw #3
+0xc4: ldr x12, [x10, #0x10]
+0xc8: lsr x15, x12, #0x21
+0xcc: eor x12, x15, x12
+0xd0: ldr x10, [x10, #0x18]
+0xd4: mul x12, x12, x1
+0xd8: lsr x15, x10, #0x21
+0xdc: eor x10, x15, x10
+0xe0: lsr x15, x12, #0x21
+0xe4: eor x12, x15, x12
+0xe8: mul x10, x10, x1
+0xec: mul x12, x12, x17
+0xf0: lsr x15, x10, #0x21
+0xf4: eor x10, x15, x10
+0xf8: lsr x15, x12, #0x21
+0xfc: eor x12, x15, x12
+0x100: scvtf d17, x12
+0x104: mul x10, x10, x17
+0x108: lsr x12, x10, #0x21
+0x10c: eor x10, x12, x10
+0x110: fmul d17, d17, d16
+0x114: scvtf d18, x10
+0x118: fadd d17, d0, d17
+0x11c: fmul d18, d18, d16
+0x120: add w16, w16, #2
+0x124: fadd d0, d17, d18
+0x128: cmp w16, w3
+0x12c: b.lt #+0xc0
+0x130: ldr x10, [x28, #0x30]  ; ImmutableOopMap {c_rarg0=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.jit.TrustBench::staticFinalDouble@43 (line 118)
+0x134: ldr wzr, [x10]  ;   {poll}
+0x138: cmp w16, w13
+0x13c: b.lt #+0xa4
+0x140: cmp w16, w14
+0x144: b.ge #+0x188
+0x148: add x10, x0, w16, sxtw #3
+0x14c: ldr x10, [x10, #0x10]
+0x150: lsr x11, x10, #0x21
+0x154: eor x10, x11, x10
+0x158: mul x10, x10, x1
+0x15c: lsr x11, x10, #0x21
+0x160: eor x10, x11, x10
+0x164: mul x10, x10, x17
+0x168: lsr x11, x10, #0x21
+0x16c: eor x10, x11, x10
+0x170: scvtf d17, x10
+0x174: fmul d17, d17, d16
+0x178: add w16, w16, #1
+0x17c: fadd d0, d0, d17
+0x180: cmp w16, w14
+0x184: b.lt #+0x148
+0x188: ldp x29, x30, [sp, #0x20]
+0x18c: add sp, sp, #0x30
+0x190: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x194: cmp sp, x8
+0x198: b.hi #+0x1d4
+0x19c: ret 
+0x1a0: mov w1, #-0x92
+0x1a4: str w14, [sp, #4]
+0x1a8: bl #<outside>  ; ImmutableOopMap {rfp=NarrowOop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.jit.TrustBench::staticFinalDouble@18 (line 118)
    ;   {runtime_call UncommonTrapBlob}
+0x1ac: nop  ;   {post_call_nop}
+0x1b0: movk xzr, #0x2c4
+0x1b4: movk xzr, #0x100
+0x1b8: fmov d0, d16
+0x1bc: b #+0x188
+0x1c0: mov w1, #-0xa
+0x1c4: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.jit.TrustBench::staticFinalDouble@8 (line 118)
    ;   {runtime_call UncommonTrapBlob}
+0x1c8: nop  ;   {post_call_nop}
+0x1cc: movk xzr, #0x2e0
+0x1d0: movk xzr, #0x200
+0x1d4: adr x8, #+0x190  ;   {internal_word}
+0x1d8: str x8, [x28, #0x4c0]
+0x1dc: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1e0: mov x8, #0xc180  ;   {runtime_call Stub::method_entry_barrier}
+0x1e4: movk x8, #0x1e54, lsl #16
+0x1e8: movk x8, #1, lsl #32
+0x1ec: blr x8
+0x1f0: b #+0x24
+0x1f4: udf #0  ;   {entry_guard}
