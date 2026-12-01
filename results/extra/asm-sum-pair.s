+0x0: nop 
+0x4: sub x9, sp, #0x14, lsl #12
+0x8: str xzr, [x9]
+0xc: sub sp, sp, #0x30
+0x10: stp x29, x30, [sp, #0x20]
+0x14: ldr w8, #+0x1bc
+0x18: ldr w9, [x28, #0x20]
+0x1c: cmp x8, x9
+0x20: b.ne #+0x1a8
+0x24: ldr w10, [x1, #0xc]  ; implicit exception: dispatches to +0x188
+0x28: cbz w10, #+0x148
+0x2c: sxtw x11, w10
+0x30: add x12, x11, #1
+0x34: and x12, x12, #0xfffffffffffffffe
+0x38: sxtw x12, w12
+0x3c: sub x13, x12, #2
+0x40: sub x12, x12, #1
+0x44: cmp x13, x11
+0x48: b.hs #+0x150
+0x4c: cmp w10, #1
+0x50: b.ls #+0x150
+0x54: cmp x12, x11
+0x58: b.hs #+0x150
+0x5c: mov w8, #0x7ffffffe
+0x60: cmp w10, w8
+0x64: b.gt #+0x16c
+0x68: ldp x14, x12, [x1, #0x10]
+0x6c: sub w13, w10, #6
+0x70: mov w11, #2
+0x74: add x0, x12, x14
+0x78: cmp w13, #2
+0x7c: b.le #+0x10c
+0x80: mov w17, #0x1f40
+0x84: sub w12, w10, w11
+0x88: cmp w13, w11
+0x8c: sub w14, w12, #6
+0x90: csel w14, wzr, w14, lt
+0x94: mov w8, #0x1f40
+0x98: cmp w14, w8
+0x9c: csel w14, w17, w14, hi
+0xa0: add w12, w14, w11
+0xa4: nop 
+0xa8: nop 
+0xac: nop 
+0xb0: add x14, x1, w11, sxtw #3
+0xb4: ldp x15, x16, [x14, #0x10]
+0xb8: add x15, x0, x15
+0xbc: ldr x0, [x14, #0x20]
+0xc0: add x15, x15, x16
+0xc4: ldr x16, [x14, #0x28]
+0xc8: add x15, x15, x0
+0xcc: ldr x0, [x14, #0x30]
+0xd0: add x15, x15, x16
+0xd4: ldr x2, [x14, #0x38]
+0xd8: add x15, x15, x0
+0xdc: ldr x16, [x14, #0x40]
+0xe0: add x15, x15, x2
+0xe4: ldr x14, [x14, #0x48]
+0xe8: add x15, x15, x16
+0xec: add w11, w11, #8
+0xf0: add x0, x15, x14
+0xf4: cmp w11, w12
+0xf8: b.lt #+0xb0
+0xfc: ldr x12, [x28, #0x30]  ; ImmutableOopMap {c_rarg1=Oop }
    ;*goto {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sumPair@27 (line 931)
+0x100: ldr wzr, [x12]  ;   {poll}
+0x104: cmp w11, w13
+0x108: b.lt #+0x84
+0x10c: cmp w11, w10
+0x110: b.ge #+0x130
+0x114: add x12, x1, w11, sxtw #3
+0x118: ldp x13, x12, [x12, #0x10]
+0x11c: add x13, x0, x13
+0x120: add w11, w11, #2
+0x124: add x0, x13, x12
+0x128: cmp w11, w10
+0x12c: b.lt #+0x114
+0x130: ldp x29, x30, [sp, #0x20]
+0x134: add sp, sp, #0x30
+0x138: ldr x8, [x28, #0x28]  ;   {poll_return}
+0x13c: cmp sp, x8
+0x140: b.hi #+0x19c
+0x144: ret 
+0x148: mov x0, xzr
+0x14c: b #+0x130
+0x150: mov x29, x1
+0x154: str w10, [sp]
+0x158: mov w1, #-0x92
+0x15c: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sumPair@7 (line 931)
    ;   {runtime_call UncommonTrapBlob}
+0x160: nop  ;   {post_call_nop}
+0x164: movk xzr, #0x258
+0x168: movk xzr, #0x100
+0x16c: mov x29, x1
+0x170: str w10, [sp]
+0x174: mov w1, #-0x9a
+0x178: bl #<outside>  ; ImmutableOopMap {rfp=Oop }
    ;*if_icmpge {reexecute=1 rethrow=0 return_oop=0}
    ; - (reexecute) meetup.cpu.CacheProbe::sumPair@7 (line 931)
    ;   {runtime_call UncommonTrapBlob}
+0x17c: nop  ;   {post_call_nop}
+0x180: movk xzr, #0x274
+0x184: movk xzr, #0x200
+0x188: mov w1, #-0xa
+0x18c: bl #<outside>  ; ImmutableOopMap {}
    ;*arraylength {reexecute=0 rethrow=0 return_oop=0}
    ; - meetup.cpu.CacheProbe::sumPair@6 (line 931)
    ;   {runtime_call UncommonTrapBlob}
+0x190: nop  ;   {post_call_nop}
+0x194: movk xzr, #0x288
+0x198: movk xzr, #0x300
+0x19c: adr x8, #+0x138  ;   {internal_word}
+0x1a0: str x8, [x28, #0x4c0]
+0x1a4: b #<outside>  ;   {runtime_call SafepointBlob}
+0x1a8: mov x8, #0x8180  ;   {runtime_call Stub::method_entry_barrier}
+0x1ac: movk x8, #0x192c, lsl #16
+0x1b0: movk x8, #1, lsl #32
+0x1b4: blr x8
+0x1b8: b #+0x24
+0x1bc: udf #1  ;   {entry_guard}
